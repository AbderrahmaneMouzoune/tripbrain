/**
 * Préparation des photos dans le navigateur, avant l'envoi : réduites et
 * réencodées en JPEG. Cela borne le poids, convertit les formats que l'API ne
 * lit pas (HEIC de l'iPhone) et retire les métadonnées, position GPS comprise.
 */

import { MAX_PHOTOS_BYTES } from '@/lib/generator/photo-import'

/** Du plus lisible au plus léger : on s'arrête au premier qui tient. */
const ATTEMPTS = [
  { edge: 2000, quality: 0.85 },
  { edge: 1600, quality: 0.8 },
  { edge: 1280, quality: 0.7 },
  { edge: 1000, quality: 0.6 },
] as const

/** Photo illisible par ce navigateur : le message est montré tel quel. */
export class PhotoFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PhotoFileError'
  }
}

/** Dimensions réduites pour que le plus grand côté tienne dans `edge`. */
export function fitWithin(
  width: number,
  height: number,
  edge: number,
): { width: number; height: number } {
  const scale = Math.min(1, edge / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

async function loadImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    // `decode` applique aussi l'orientation de la photo.
    await image.decode()
    return image
  } catch {
    throw new PhotoFileError(
      'Ce fichier n’est pas une photo lisible. Essayez une capture d’écran.',
    )
  } finally {
    URL.revokeObjectURL(url)
  }
}

function encode(
  image: HTMLImageElement,
  edge: number,
  quality: number,
): Promise<Blob | null> {
  const { width, height } = fitWithin(
    image.naturalWidth,
    image.naturalHeight,
    edge,
  )
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return Promise.resolve(null)
  // Le JPEG n'a pas de transparence : sans fond, elle deviendrait noire.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  context.drawImage(image, 0, 0, width, height)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/** Les photos choisies, prêtes à partir : JPEG en base64. */
export async function preparePhotos(files: readonly File[]): Promise<string[]> {
  const budget = MAX_PHOTOS_BYTES / files.length
  const photos: string[] = []
  // Une à la fois : décoder quatre photos de 48 Mpx ensemble ferait tomber la
  // WebView d'un téléphone modeste.
  for (const file of files) {
    const image = await loadImage(file)
    let fitting: Blob | null = null
    for (const { edge, quality } of ATTEMPTS) {
      const blob = await encode(image, edge, quality)
      if (blob && blob.size <= budget) {
        fitting = blob
        break
      }
    }
    if (!fitting) {
      throw new PhotoFileError(
        'Cette photo n’a pas pu être préparée. Essayez-en une autre.',
      )
    }
    photos.push(await toBase64(fitting))
  }
  return photos
}
