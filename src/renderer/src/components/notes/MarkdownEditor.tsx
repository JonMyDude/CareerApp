import { useEffect, useRef } from 'react'
import { Box } from '@chakra-ui/react'
import { Crepe } from '@milkdown/crepe'
import { editorViewCtx, parserCtx, remarkCtx } from '@milkdown/kit/core'
import { linkSchema } from '@milkdown/kit/preset/commonmark'
import { Fragment, Slice, type Mark } from '@milkdown/kit/prose/model'
import { outline, replaceAll } from '@milkdown/kit/utils'
import '@milkdown/crepe/theme/common/style.css'
import { attachmentDataUrl, isAttachment } from '../../lib/noteFiles'

/** What the note screen can do with its editor once it is ready. */
export interface EditorApi {
  markdown: () => string
  /** At the cursor: inline into the paragraph, or as blocks. */
  insert: (markdown: string, inline?: boolean) => void
  /** The whole document, e.g. after it changed on another device. */
  replace: (markdown: string) => void
  /** Deletes every link to `url`, and any image showing it, in one undoable step. */
  removeLinksTo: (url: string) => void
  headings: () => { text: string; level: number; id: string }[]
  /** The editor's own remark parser, so exports read the note as it does. */
  parse: (markdown: string) => unknown
  focus: () => void
}

interface Props {
  /** Read once, when the editor is made. */
  initial: string
  /** After each change, already debounced by the editor. */
  onChange: (markdown: string) => void
  onReady: (api: EditorApi | null) => void
  /** The last Markdown, as the editor goes away: nothing typed is lost. */
  onDispose: (markdown: string) => void
  /** For an image block's own upload button: resolves with the image's URL. */
  uploadImage: (file: File) => Promise<string>
}

/**
 * Milkdown's Crepe: a WYSIWYG Markdown editor with a "/" menu for blocks, a
 * drag handle and + on each block, a toolbar on selection, checklists,
 * tables, code and maths. The note stays Markdown throughout.
 *
 * No AI feature (it would call out), and images resolve through the cloud
 * API: the page's CSP blocks any other image source anyway.
 */
export default function MarkdownEditor({
  initial,
  onChange,
  onReady,
  onDispose,
  uploadImage
}: Props): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null)
  const props = useRef({ initial, onChange, onReady, onDispose, uploadImage })
  useEffect(() => {
    props.current = { initial, onChange, onReady, onDispose, uploadImage }
  })

  useEffect(() => {
    const crepe = new Crepe({
      root: root.current,
      defaultValue: props.current.initial,
      features: { [Crepe.Feature.AI]: false, [Crepe.Feature.TopBar]: false },
      featureConfigs: {
        [Crepe.Feature.Placeholder]: { text: 'Write, or press / for headings, checklists, tables…', mode: 'block' },
        [Crepe.Feature.ImageBlock]: {
          onUpload: (file) => props.current.uploadImage(file),
          proxyDomURL: (url) => (isAttachment(url) ? attachmentDataUrl(url) : url)
        }
      }
    })
    crepe.on((listener) => listener.markdownUpdated((_ctx, markdown) => props.current.onChange(markdown)))
    // Milkdown blanks any href it doesn't know (http, mailto and the like are
    // fine) when it draws a link, so a file's link would lose its address in
    // the page, and on copy and paste. It keeps it in data-href, read back first.
    crepe.editor.config((ctx) =>
      ctx.update(linkSchema.key, (base) => (inner) => {
        const spec = base(inner)
        return {
          ...spec,
          // Typing at a link's end is plain text, not more link: as in most editors.
          inclusive: false,
          toDOM: (mark: Mark, inline: boolean) => {
            const [tag, attrs] = spec.toDOM?.(mark, inline) as [string, Record<string, unknown>]
            return [tag, { ...attrs, 'data-href': mark.attrs.href }, 0]
          },
          parseDOM: [
            {
              tag: 'a[href]',
              getAttrs: (dom: HTMLElement) => ({
                href: dom.getAttribute('data-href') || dom.getAttribute('href'),
                title: dom.getAttribute('title')
              })
            }
          ]
        }
      })
    )

    const ctx = (): typeof crepe.editor.ctx => crepe.editor.ctx
    const api: EditorApi = {
      markdown: () => crepe.getMarkdown(),
      insert: (markdown, inline = false) => {
        const view = ctx().get(editorViewCtx)
        const doc = ctx().get(parserCtx)(markdown)
        if (!doc) return
        const paragraph = view.state.schema.nodes.paragraph
        // Inline: the parsed paragraph's content goes into the current one.
        // Blocks: an empty paragraph follows them for the cursor, so it never
        // rests on an image the next insert would replace.
        const content =
          inline && doc.firstChild?.type === paragraph
            ? doc.firstChild.content
            : doc.content.append(Fragment.from(paragraph.create()))
        const tr = view.state.tr.replaceSelection(new Slice(content, 0, 0))
        // A plain space after an inline file link, so the next one doesn't
        // stick to it and typing on isn't part of the link.
        if (inline) tr.insert(tr.selection.to, view.state.schema.text(' ')).setStoredMarks([])
        view.dispatch(tr.scrollIntoView())
      },
      replace: (markdown) => crepe.editor.action(replaceAll(markdown)),
      removeLinksTo: (url) => {
        const view = ctx().get(editorViewCtx)
        const ranges: [number, number][] = []
        view.state.doc.descendants((node, pos) => {
          const linked = node.isText && node.marks.some((mark) => mark.type.name === 'link' && mark.attrs.href === url)
          if (linked || node.attrs.src === url) ranges.push([pos, pos + node.nodeSize])
        })
        if (ranges.length === 0) return
        const tr = view.state.tr
        for (const [from, to] of ranges.reverse()) tr.delete(from, to)
        view.dispatch(tr)
      },
      headings: () => crepe.editor.action(outline()),
      parse: (markdown) => {
        const remark = ctx().get(remarkCtx)
        return remark.runSync(remark.parse(markdown))
      },
      focus: () => ctx().get(editorViewCtx).focus()
    }

    let ready = false
    const created = crepe.create().then(() => {
      ready = true
      props.current.onReady(api)
    })
    return () => {
      if (ready) props.current.onDispose(crepe.getMarkdown())
      props.current.onReady(null)
      void created.then(() => crepe.destroy())
    }
  }, [])

  return <Box ref={root} className="note-editor" />
}
