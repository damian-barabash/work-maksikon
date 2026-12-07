/** load a File into an <img> */
export function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { res(img); setTimeout(() => URL.revokeObjectURL(url), 1000) }
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('file_type')) }
    img.src = url
  })
}

function toBlob(c: HTMLCanvasElement, q: number): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode'))), 'image/jpeg', q))
}

/** downscale to `max` px on the longer side, JPEG */
export async function compressImage(file: File, max = 1800, q = 0.82): Promise<Blob> {
  const img = await loadImage(file)
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
  const c = document.createElement('canvas')
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k)
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height)
  ctx.drawImage(img, 0, 0, c.width, c.height)
  return toBlob(c, q)
}

/** square crop: (cx, cy) = centre in 0..1 of the image, zoom ≥ 1 (1 = largest square that fits) */
export async function cropSquare(img: HTMLImageElement, cx: number, cy: number, zoom: number, size = 640): Promise<Blob> {
  const w = img.naturalWidth, h = img.naturalHeight
  const side = Math.min(w, h) / zoom
  let sx = cx * w - side / 2, sy = cy * h - side / 2
  sx = Math.max(0, Math.min(w - side, sx)); sy = Math.max(0, Math.min(h - side, sy))
  const c = document.createElement('canvas')
  c.width = size; c.height = size
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size)
  return toBlob(c, 0.86)
}

export const isImage = (f: File) => /^image\/(jpeg|png|webp|heic|heif)$/i.test(f.type) || /\.(jpe?g|png|webp|heic)$/i.test(f.name)
export const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)
export const safeName = (name: string) => name.normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').slice(-80)
