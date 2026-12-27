import { ImageMagick, MagickImageInfo, MagickReadSettings, ResourceLimits,
  initializeImageMagick } from '@imagemagick/magick-wasm'

export async function initDecoder(wasm) {
  await initializeImageMagick(wasm)
  // Keep the worker within its memory budget. Never spill private pixels to disk.
  ResourceLimits.memory = 128n * 1024n * 1024n
  ResourceLimits.disk = 0n
  ResourceLimits.listLength = 128n
  ResourceLimits.maxProfileSize = 5_000_000n
}

export function decode(bytes,format) {
  const codec = format.toUpperCase()
  const settings = new MagickReadSettings({format:codec})
  const info = MagickImageInfo.create(bytes,settings)
  const {width,height} = info
  if (info.format !== codec || !width || !height || width*height > 50_000_000)
    throw new Error('Unsupported dimensions or format')
  return ImageMagick.readCollection(bytes,settings,frames => {
    let pixels = 0
    if (!frames.length) throw new Error('No decoded frame')
    for (const frame of frames) {
      pixels += frame.width*frame.height
      if (frame.format !== codec || pixels > 50_000_000) throw new Error('Invalid frame')
    }
    return {width,height}
  })
}
