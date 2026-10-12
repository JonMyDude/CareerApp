import { useEffect, useState } from 'react'
import { Box, chakra, Flex, IconButton, Spinner, Text } from '@chakra-ui/react'
import { LuZoomIn, LuZoomOut } from 'react-icons/lu'
import { ipcErrorMessage } from '../store/ipcError'
import { iconButton } from '../theme/styles'

/**
 * Exam pages, cut into images by scripts/matura. They come through the API
 * (an <img> can't carry the Access token), so each is fetched once and kept as
 * a data URL for the rest of the session.
 */
const cache = new Map<string, Promise<string>>()

function load(path: string): Promise<string> {
  let image = cache.get(path)
  if (!image) {
    image = window.api.matura.image(path).then(({ mime, base64 }) => `data:${mime};base64,${base64}`)
    // A failed fetch is retried next time rather than remembered.
    image.catch(() => cache.delete(path))
    cache.set(path, image)
  }
  return image
}

/** Starts fetching images before they're shown, e.g. the next task's. */
export function preloadMaturaImages(paths: string[]): void {
  for (const path of paths) void load(path).catch(() => {})
}

function Page({ path, alt }: { path: string; alt: string }): React.JSX.Element {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    setSrc(null)
    setFailed(null)
    load(path).then(
      (image) => current && setSrc(image),
      (error) => current && setFailed(ipcErrorMessage(error))
    )
    return () => {
      current = false
    }
  }, [path])

  if (failed) {
    return (
      <Text px="4" py="6" fontSize="13px" color="app.danger" role="alert">
        {failed}
      </Text>
    )
  }
  if (!src) {
    return (
      <Flex align="center" justify="center" h="160px">
        <Spinner color="app.accent" size="sm" />
      </Flex>
    )
  }
  return <chakra.img src={src} alt={alt} display="block" w="full" css={{ filter: 'brightness(var(--app-paper-brightness))' }} />
}

/**
 * A stack of images on a sheet of paper. On a phone the print is small, so
 * the zoom button doubles it and the sheet scrolls sideways.
 */
export default function MaturaImages({ paths, alt }: { paths: string[]; alt: string }): React.JSX.Element {
  const [zoomed, setZoomed] = useState(false)
  return (
    <Box position="relative" bg="app.paper" borderWidth="1px" borderColor="app.border" borderRadius="12px" overflow="hidden">
      <Box overflowX={zoomed ? 'auto' : 'hidden'}>
        <Box w={zoomed ? '200%' : 'full'}>
          {paths.map((path) => (
            <Page key={path} path={path} alt={alt} />
          ))}
        </Box>
      </Box>
      <IconButton
        aria-label={zoomed ? 'Pomanjšaj' : 'Povečaj'}
        title={zoomed ? 'Pomanjšaj' : 'Povečaj'}
        size="xs"
        position="absolute"
        top="1.5"
        right="1.5"
        {...iconButton}
        bg="app.surface"
        borderWidth="1px"
        borderColor="app.border"
        onClick={() => setZoomed((value) => !value)}
      >
        {zoomed ? <LuZoomOut /> : <LuZoomIn />}
      </IconButton>
    </Box>
  )
}
