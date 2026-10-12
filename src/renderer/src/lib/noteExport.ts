import type { ExportResult } from '@shared/types'
import { attachmentDataUrl, fileNameOf, isAttachment, markdownToText } from './noteFiles'

/**
 * A note exported to Markdown, plain text, Word or PDF. Word and PDF are
 * built from the Markdown tree the editor itself parses (its remark, with
 * tables, checkboxes and image blocks), so they match what's on screen.
 *
 * Exported files are paper, white whatever the app's theme: their few
 * colours are print colours, here rather than in theme.css.
 */

export type ExportFormat = 'md' | 'docx' | 'pdf' | 'txt'

export interface NoteForExport {
  title: string
  markdown: string
  /** The editor's remark parser. */
  parse: (markdown: string) => unknown
}

/** The parts of an mdast node read here; Crepe adds `image-block` and remark-math `math`. */
interface MdNode {
  type: string
  children?: MdNode[]
  value?: string
  depth?: number
  ordered?: boolean | null
  start?: number | null
  checked?: boolean | null
  url?: string
  title?: string | null
}

interface LoadedImage {
  dataUrl: string
  width: number
  height: number
  docxType: 'png' | 'jpg' | 'gif' | 'bmp'
  /** Word takes only those four types; anything else goes as PNG. */
  docxData: string
}

type Images = Map<string, LoadedImage>

/** Only these stay links in an exported file. */
const safeHref = (url: string): boolean => /^(https?:|mailto:|file:)/i.test(url)

const fileBase = (title: string): string =>
  title
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/, '')
    .trim()
    .slice(0, 80) || 'Note'

const ATTACHED_IMAGE = /!\[[^\]]*\]\((attachment:[^)\s]+)(\s+"[^"]*")?\)/g
const ATTACHED_LINK = /\]\((attachment:[^)\s]+)\)/g

export async function exportNote(format: ExportFormat, note: NoteForExport): Promise<ExportResult> {
  const fileName = `${fileBase(note.title)}.${format}`
  if (format === 'md') return window.api.export.note(fileName, 'md', toMarkdown(note))
  if (format === 'txt') return window.api.export.note(fileName, 'txt', toText(note))
  const tree = note.parse(note.markdown) as MdNode
  const images = await loadImages(tree)
  if (format === 'pdf') return window.api.export.note(fileName, 'pdf', toHtmlDocument(note.title, tree, images))
  return window.api.export.note(fileName, 'docx', await toDocx(note.title, tree, images))
}

/** Attachments become plain file names, to sit next to the .md if copied there. */
function toMarkdown({ title, markdown }: NoteForExport): string {
  const body = markdown
    .replace(ATTACHED_IMAGE, (_, url: string, caption = '') => `![${fileNameOf(url)}](<${fileNameOf(url)}>${caption})`)
    .replace(ATTACHED_LINK, (_, url: string) => `](<${fileNameOf(url)}>)`)
  return `${title ? `# ${title}\n\n` : ''}${body}\n`
}

function toText({ title, markdown }: NoteForExport): string {
  const body = markdownToText(markdown.replace(ATTACHED_IMAGE, (_, url: string) => `[Image: ${fileNameOf(url)}]`))
  return title ? `${title}\n${'='.repeat(Math.min(title.length, 60))}\n\n${body}\n` : `${body}\n`
}

const IMAGE_MIME: Record<string, LoadedImage['docxType']> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/bmp': 'bmp'
}

async function loadImages(tree: MdNode): Promise<Images> {
  const urls = new Set<string>()
  const walk = (node: MdNode): void => {
    if ((node.type === 'image' || node.type === 'image-block') && node.url && isAttachment(node.url)) urls.add(node.url)
    node.children?.forEach(walk)
  }
  walk(tree)

  const images: Images = new Map()
  for (const url of urls) {
    try {
      const dataUrl = await attachmentDataUrl(url)
      const image = new Image()
      // onload, not decode(): decode() waits for a paint, and a hidden window never paints.
      await new Promise((resolve, reject) => {
        image.onload = resolve
        image.onerror = reject
        image.src = dataUrl
      })
      const width = image.naturalWidth || 600
      const height = image.naturalHeight || 400
      const docxType = IMAGE_MIME[dataUrl.slice(5, dataUrl.indexOf(';'))]
      let docxData = dataUrl
      if (!docxType) {
        const canvas = Object.assign(document.createElement('canvas'), { width, height })
        canvas.getContext('2d')?.drawImage(image, 0, 0, width, height)
        docxData = canvas.toDataURL('image/png')
      }
      images.set(url, { dataUrl, width, height, docxType: docxType ?? 'png', docxData })
    } catch {
      // A missing or broken image becomes a line of text.
    }
  }
  return images
}

/* ---------- PDF: HTML for the desktop to print ---------- */

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char] ?? char)

function html(node: MdNode, images: Images): string {
  const inner = (): string => (node.children ?? []).map((child) => html(child, images)).join('')
  const value = escapeHtml(node.value ?? '')
  switch (node.type) {
    case 'paragraph':
      return `<p>${inner()}</p>`
    case 'heading':
      return `<h${node.depth}>${inner()}</h${node.depth}>`
    case 'blockquote':
      return `<blockquote>${inner()}</blockquote>`
    case 'list':
      return node.ordered ? `<ol start="${node.start ?? 1}">${inner()}</ol>` : `<ul>${inner()}</ul>`
    case 'listItem':
      return typeof node.checked === 'boolean'
        ? `<li class="task" data-done="${node.checked}">${inner()}</li>`
        : `<li>${inner()}</li>`
    case 'code':
    case 'math':
      return `<pre><code>${value}</code></pre>`
    case 'thematicBreak':
      return '<hr>'
    case 'table':
      return `<table>${(node.children ?? [])
        .map((row, index) => {
          const tag = index === 0 ? 'th' : 'td'
          return `<tr>${(row.children ?? []).map((cell) => `<${tag}>${html({ ...cell, type: 'cell' }, images)}</${tag}>`).join('')}</tr>`
        })
        .join('')}</table>`
    case 'text':
    case 'html':
      return value
    case 'strong':
      return `<strong>${inner()}</strong>`
    case 'emphasis':
      return `<em>${inner()}</em>`
    case 'delete':
      return `<del>${inner()}</del>`
    case 'inlineCode':
    case 'inlineMath':
      return `<code>${value}</code>`
    case 'break':
      return '<br>'
    case 'link': {
      const url = node.url ?? ''
      if (isAttachment(url)) return `<span class="file">${inner()}</span>`
      return safeHref(url) ? `<a href="${escapeHtml(url)}">${inner()}</a>` : inner()
    }
    case 'image':
    case 'image-block': {
      const image = images.get(node.url ?? '')
      if (!image) return `<span class="missing">[Image: ${escapeHtml(fileNameOf(node.url ?? ''))}]</span>`
      const caption =
        node.type === 'image-block' && node.title ? `<figcaption>${escapeHtml(node.title)}</figcaption>` : ''
      return `<figure><img src="${image.dataUrl}" alt="">${caption}</figure>`
    }
    default:
      return inner()
  }
}

const PRINT_CSS = `
  @page { margin: 22mm 20mm; }
  body { font: 11pt/1.6 "Segoe UI", "Helvetica Neue", Arial, sans-serif; color: #1b1d21; }
  h1, h2, h3, h4, h5, h6 { font-family: Georgia, Cambria, "Times New Roman", serif; line-height: 1.25; margin: 1.4em 0 0.4em; break-after: avoid; }
  h1.title { font-size: 26pt; margin-top: 0; }
  h1 { font-size: 20pt; } h2 { font-size: 16pt; } h3 { font-size: 13.5pt; } h4, h5, h6 { font-size: 11.5pt; }
  p { margin: 0 0 0.7em; }
  a { color: #2f5394; }
  ul, ol { padding-left: 1.5em; margin: 0 0 0.7em; }
  li > p { margin: 0; }
  li.task { list-style: none; position: relative; }
  li.task::before { content: "☐"; position: absolute; left: -1.35em; }
  li.task[data-done="true"]::before { content: "☑"; }
  li.task[data-done="true"] > p { color: #6b7280; text-decoration: line-through; }
  blockquote { margin: 0 0 0.7em; padding: 0.1em 0 0.1em 1em; border-left: 3px solid #d0d4da; color: #4b5260; }
  pre { background: #f4f5f7; border-radius: 6px; padding: 10px 12px; white-space: pre-wrap; font-size: 9.5pt; break-inside: avoid; }
  code { font-family: "Cascadia Mono", Consolas, monospace; font-size: 0.92em; background: #f4f5f7; border-radius: 4px; padding: 0 3px; }
  pre code { background: none; padding: 0; }
  hr { border: 0; border-top: 1px solid #d0d4da; margin: 1.4em 0; }
  table { border-collapse: collapse; width: 100%; margin: 0 0 0.9em; font-size: 10pt; }
  th, td { border: 1px solid #d0d4da; padding: 5px 8px; text-align: left; vertical-align: top; }
  th { background: #f4f5f7; }
  figure { margin: 0.6em 0 1em; break-inside: avoid; }
  img { max-width: 100%; max-height: 220mm; }
  figcaption { font-size: 9pt; color: #6b7280; margin-top: 4px; }
  .file::before { content: "📎 "; }
  .missing { color: #6b7280; font-style: italic; }
`

function toHtmlDocument(title: string, tree: MdNode, images: Images): string {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${escapeHtml(title || 'Note')}</title><style>${PRINT_CSS}</style></head>
<body>${title ? `<h1 class="title">${escapeHtml(title)}</h1>` : ''}${html({ ...tree, type: 'root' }, images)}</body></html>`
}

/* ---------- Word ---------- */

async function toDocx(title: string, tree: MdNode, images: Images): Promise<string> {
  // Loaded on first use: most sessions never export.
  const d = await import('docx')
  const MONO = 'Consolas'
  const GREY = 'BBBBBB'
  const HEADINGS = [
    d.HeadingLevel.HEADING_1,
    d.HeadingLevel.HEADING_2,
    d.HeadingLevel.HEADING_3,
    d.HeadingLevel.HEADING_4,
    d.HeadingLevel.HEADING_5,
    d.HeadingLevel.HEADING_6
  ]

  interface Style {
    bold?: boolean
    italics?: boolean
    strike?: boolean
    mono?: boolean
  }
  type Inline =
    InstanceType<typeof d.TextRun> | InstanceType<typeof d.ExternalHyperlink> | InstanceType<typeof d.ImageRun>
  type Block = InstanceType<typeof d.Paragraph> | InstanceType<typeof d.Table>

  const run = (text: string, style: Style): InstanceType<typeof d.TextRun> =>
    new d.TextRun({
      text,
      bold: style.bold,
      italics: style.italics,
      strike: style.strike,
      font: style.mono ? MONO : undefined
    })
  const textOf = (node: MdNode): string => node.value ?? (node.children ?? []).map(textOf).join('')

  function picture(node: MdNode): Inline {
    const image = images.get(node.url ?? '')
    if (!image) return run(`[Image: ${fileNameOf(node.url ?? '')}]`, { italics: true })
    // 600 px is the text width of an A4 page with Word's default margins.
    const scale = Math.min(1, 600 / image.width)
    return new d.ImageRun({
      type: image.docxType,
      data: image.docxData,
      transformation: { width: Math.round(image.width * scale), height: Math.round(image.height * scale) }
    })
  }

  function inline(nodes: MdNode[], style: Style = {}): Inline[] {
    return nodes.flatMap((node): Inline[] => {
      switch (node.type) {
        case 'text':
          // A line break inside a paragraph is a space in Markdown.
          return [run((node.value ?? '').replace(/\n/g, ' '), style)]
        case 'strong':
          return inline(node.children ?? [], { ...style, bold: true })
        case 'emphasis':
          return inline(node.children ?? [], { ...style, italics: true })
        case 'delete':
          return inline(node.children ?? [], { ...style, strike: true })
        case 'inlineCode':
        case 'inlineMath':
          return [run(node.value ?? '', { ...style, mono: true })]
        case 'break':
          return [new d.TextRun({ break: 1 })]
        case 'link': {
          const url = node.url ?? ''
          if (!safeHref(url)) return inline(node.children ?? [], style)
          return [
            new d.ExternalHyperlink({
              link: url,
              children: [new d.TextRun({ text: textOf(node), style: 'Hyperlink' })]
            })
          ]
        }
        case 'image':
        case 'image-block':
          return [picture(node)]
        default:
          return inline(node.children ?? [], style)
      }
    })
  }

  // Each ordered list is its own numbering instance, so each counts from 1.
  let lists = 0

  function blocks(nodes: MdNode[], indent = 0, quote = false): Block[] {
    const paragraph = (options: ConstructorParameters<typeof d.Paragraph>[0] & object): Block =>
      new d.Paragraph({
        ...(indent ? { indent: { left: indent * 360 } } : {}),
        ...(quote ? { border: { left: { style: d.BorderStyle.SINGLE, size: 12, color: GREY, space: 10 } } } : {}),
        ...options
      })

    return nodes.flatMap((node): Block[] => {
      switch (node.type) {
        case 'paragraph':
          return [paragraph({ children: inline(node.children ?? []) })]
        case 'heading':
          return [paragraph({ heading: HEADINGS[(node.depth ?? 1) - 1], children: inline(node.children ?? []) })]
        case 'blockquote':
          return blocks(node.children ?? [], indent + 1, true)
        case 'list':
          return list(node, indent, quote)
        case 'code':
        case 'math':
          return (node.value ?? '').split('\n').map((line) =>
            paragraph({
              children: [run(line || ' ', { mono: true })],
              spacing: { after: 0 },
              shading: { type: d.ShadingType.CLEAR, color: 'auto', fill: 'F4F5F7' }
            })
          )
        case 'thematicBreak':
          return [paragraph({ border: { bottom: { style: d.BorderStyle.SINGLE, size: 6, color: GREY, space: 1 } } })]
        case 'table':
          return [
            new d.Table({
              width: { size: 100, type: d.WidthType.PERCENTAGE },
              rows: (node.children ?? []).map(
                (row, index) =>
                  new d.TableRow({
                    tableHeader: index === 0,
                    children: (row.children ?? []).map(
                      (cell) =>
                        new d.TableCell({
                          children: [new d.Paragraph({ children: inline(cell.children ?? [], { bold: index === 0 }) })]
                        })
                    )
                  })
              )
            }),
            paragraph({})
          ]
        case 'image-block':
          return [paragraph({ children: [picture(node)] })]
        case 'html':
          return [paragraph({ children: [run(node.value ?? '', {})] })]
        default:
          return node.children ? blocks(node.children, indent, quote) : []
      }
    })
  }

  function list(node: MdNode, indent: number, quote: boolean): Block[] {
    const instance = ++lists
    const level = Math.min(indent, 8)
    return (node.children ?? []).flatMap((item) => {
      const [first, ...rest] = item.children ?? []
      const lead = first?.type === 'paragraph' ? inline(first.children ?? []) : []
      const head =
        typeof item.checked === 'boolean'
          ? new d.Paragraph({
              indent: { left: (indent + 1) * 360 + 360, hanging: 360 },
              children: [run(item.checked ? '☑  ' : '☐  ', {}), ...lead]
            })
          : node.ordered
            ? new d.Paragraph({ numbering: { reference: 'ordered', level, instance }, children: lead })
            : new d.Paragraph({ bullet: { level }, children: lead })
      return [head, ...blocks(first?.type === 'paragraph' ? rest : (item.children ?? []), indent + 1, quote)]
    })
  }

  const document = new d.Document({
    creator: 'Career App',
    title: title || 'Note',
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    numbering: {
      config: [
        {
          reference: 'ordered',
          levels: Array.from({ length: 9 }, (_, level) => ({
            level,
            format: d.LevelFormat.DECIMAL,
            text: `%${level + 1}.`,
            alignment: d.AlignmentType.START,
            style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } }
          }))
        }
      ]
    },
    sections: [
      {
        children: [
          ...(title ? [new d.Paragraph({ heading: d.HeadingLevel.TITLE, children: [new d.TextRun(title)] })] : []),
          ...blocks(tree.children ?? [])
        ]
      }
    ]
  })
  return d.Packer.toBase64String(document)
}
