import { inflateSync } from "fflate"

/**
 * Metadades d'imatge: chunks de text PNG (tEXt/zTXt/iTXt) i EXIF JPEG
 * (IFD0 + sub-IFD Exif + GPS), amb etiquetes conegudes en anglès.
 */

export interface MetaEntry {
  group: string
  key: string
  value: string
}

export interface ImageMetadata {
  format: string
  entries: MetaEntry[]
}

const MAX_ENTRIES = 200
const MAX_TEXT = 300

const PNG_COLOR_TYPES: Record<number, string> = {
  0: "Grayscale",
  2: "Truecolor (RGB)",
  3: "Palette",
  4: "Grayscale + alpha",
  6: "Truecolor + alpha (RGBA)",
}

const PNG_RENDERING_INTENTS: Record<number, string> = {
  0: "Perceptual",
  1: "Relative colorimetric",
  2: "Saturation",
  3: "Absolute colorimetric",
}

const EXIF_TAG_NAMES: Record<number, string> = {
  0x010e: "ImageDescription",
  0x010f: "Make",
  0x0110: "Model",
  0x0112: "Orientation",
  0x011a: "XResolution",
  0x011b: "YResolution",
  0x0128: "ResolutionUnit",
  0x0131: "Software",
  0x0132: "DateTime",
  0x013b: "Artist",
  0x013e: "WhitePoint",
  0x0103: "Compression",
  0x0111: "StripOffsets",
  0x0115: "SamplesPerPixel",
  0x0116: "RowsPerStrip",
  0x0117: "StripByteCounts",
  0x011c: "PlanarConfiguration",
  0x0201: "JPEGInterchangeFormat",
  0x0202: "JPEGInterchangeFormatLength",
  0x8298: "Copyright",
  0x829a: "ExifImageWidth",
  0x829d: "ExifImageHeight",
  0x83bb: "Comment",
  0x8769: "ExifOffset",
  0x8825: "GPSOffset",
  0x9000: "ExifVersion",
  0x9003: "DateTimeOriginal",
  0x9004: "DateTimeDigitized",
  0x9201: "ShutterSpeedValue",
  0x9202: "ApertureValue",
  0x9204: "ExposureBiasValue",
  0x9205: "MaxApertureValue",
  0x9206: "SubjectDistance",
  0x9207: "MeteringMode",
  0x9208: "LightSource",
  0x9209: "Flash",
  0x920a: "FocalLength",
  0x9286: "UserComment",
  0xa000: "FlashpixVersion",
  0xa001: "ColorSpace",
  0xa002: "PixelXDimension",
  0xa003: "PixelYDimension",
  0xa004: "FocalPlaneXResolution",
  0xa005: "FocalPlaneYResolution",
  0xa208: "SensingMethod",
  0xa20e: "FocalLengthIn35mmFilm",
  0xa20f: "SceneCaptureType",
  0xa401: "CustomRendered",
  0xa402: "ExposureMode",
  0xa403: "WhiteBalance",
  0xa404: "DigitalZoomRatio",
  0xa405: "FocalLengthIn35mm",
  0xa406: "SceneCaptureType2",
  0xa407: "GainControl",
  0xa408: "Contrast",
  0xa40c: "SubjectDistanceRange",
  0xa420: "ImageUniqueID",
}

const EXIF_SUB_TAG_NAMES: Record<number, string> = {
  0x829a: "ExposureTime",
  0x829d: "FNumber",
  0x8822: "ExposureProgram",
  0x8824: "SpectralSensitivity",
  0x8827: "ISOSpeedRatings",
  0x8828: "OECF",
  0x8830: "ExifVersion",
  0x8832: "FlashpixVersion",
  0x9000: "ExifVersion",
  0x9003: "DateTimeOriginal",
  0x9004: "DateTimeDigitized",
  0x9101: "ComponentsConfiguration",
  0x9102: "CompressedBitsPerPixel",
  0x9201: "ShutterSpeedValue",
  0x9202: "ApertureValue",
  0x9203: "BrightnessValue",
  0x9204: "ExposureBiasValue",
  0x9205: "MaxApertureValue",
  0x9206: "SubjectDistanceRange",
  0x9207: "MeteringMode",
  0x9208: "LightSource",
  0x9209: "Flash",
  0x920a: "FocalLength",
  0x9286: "UserComment",
  0xa001: "ColorSpace",
  0xa002: "PixelXDimension",
  0xa003: "PixelYDimension",
  0xa20e: "FocalLengthIn35mmFilm",
  0xa405: "FocalLengthIn35mm",
}

const GPS_TAG_NAMES: Record<number, string> = {
  0x0000: "GPSVersionID",
  0x0001: "GPSLatitudeRef",
  0x0002: "GPSLatitude",
  0x0003: "GPSLongitudeRef",
  0x0004: "GPSLongitude",
  0x0005: "GPSAltitudeRef",
  0x0006: "GPSAltitude",
  0x0007: "GPSTimeStamp",
  0x0008: "GPSSatellites",
  0x0009: "GPSStatus",
  0x000a: "GPSMeasureMode",
  0x000b: "GPSDOP",
  0x000c: "GPSSpeedRef",
  0x000d: "GPSSpeed",
  0x000e: "GPSTrackRef",
  0x000f: "GPSTrack",
  0x0010: "GPSImgDirectionRef",
  0x0011: "GPSImgDirection",
  0x0012: "GPSMapDatum",
  0x0013: "GPSDestLatitudeRef",
  0x0014: "GPSDestLatitude",
  0x0015: "GPSDestLongitudeRef",
  0x0016: "GPSDestLongitude",
}

const ORIENTATION_NAMES: Record<number, string> = {
  1: "Row 0 top, column 0 left",
  2: "Row 0 top, column 0 right",
  3: "Row 0 bottom, column 0 right",
  4: "Row 0 bottom, column 0 left",
  5: "Row 0 left, column 0 top",
  6: "Row 0 right, column 0 top",
  7: "Row 0 right, column 0 bottom",
  8: "Row 0 left, column 0 bottom",
}

const RESOLUTION_UNITS: Record<number, string> = { 2: "inches", 3: "centimeters" }

const EXPOSURE_PROGRAMS: Record<number, string> = {
  0: "Undefined",
  1: "Manual",
  2: "Program normal",
  3: "Aperture priority",
  4: "Shutter priority",
  5: "Creative program",
  6: "Action program",
  7: "Portrait mode",
  8: "Landscape mode",
}

const METERING_MODES: Record<number, string> = {
  0: "Unknown",
  1: "Average",
  2: "Center-weighted average",
  3: "Spot",
  4: "Multi-spot",
  5: "Multi-segment",
  6: "Partial",
}

const FLASH_VALUES: Record<number, string> = {
  0: "No flash",
  1: "Fired",
  5: "Fired (return not detected)",
  7: "Fired (return detected)",
  8: "Flash did not fire (auto)",
  9: "Flash did not fire ( compulsory)",
  16: "No flash function",
  24: "Fired (return not detected, auto)",
}

const TYPE_SIZES: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8, 12: 8 }

function latin1(bytes: Uint8Array): string {
  let out = ""
  for (let index = 0; index < bytes.length; index += 1) out += String.fromCharCode(bytes[index])
  return out
}

function utf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes)
}

function truncate(value: string, limit = MAX_TEXT): string {
  return value.length > limit ? `${value.slice(0, limit)}…` : value
}

function formatRational(numerator: number, denominator: number): string {
  if (denominator === 0) return "∞"
  const value = numerator / denominator
  if (Number.isInteger(value)) return String(value)
  return value.toFixed(4).replace(/0+$/, "").replace(/\.$/, "")
}

// --- PNG --------------------------------------------------------------------

function splitNulParts(data: Uint8Array, count: number): Uint8Array[] | undefined {
  const parts: Uint8Array[] = []
  let start = 0
  for (let index = 0; index < data.length && parts.length < count - 1; index += 1) {
    if (data[index] === 0) {
      parts.push(data.subarray(start, index))
      start = index + 1
    }
  }
  if (parts.length !== count - 1) return undefined
  parts.push(data.subarray(start))
  return parts
}

function parsePng(bytes: Uint8Array): ImageMetadata {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const entries: MetaEntry[] = []
  const textEntries: MetaEntry[] = []
  const chunkCounts = new Map<string, number>()
  let offset = 8
  let chunks = 0

  while (offset + 8 <= bytes.length && chunks < 5000 && entries.length + textEntries.length < MAX_ENTRIES) {
    const length = view.getUint32(offset)
    if (length > 64 * 1024 * 1024) break
    const type = latin1(bytes.subarray(offset + 4, offset + 8))
    const dataStart = offset + 8
    if (dataStart + length + 4 > bytes.length) break
    chunks += 1
    chunkCounts.set(type, (chunkCounts.get(type) ?? 0) + 1)
    const data = bytes.subarray(dataStart, dataStart + length)

    if (type === "IHDR" && length >= 13) {
      entries.push({ group: "PNG", key: "Dimensions", value: `${view.getUint32(dataStart)} × ${view.getUint32(dataStart + 4)}` })
      entries.push({ group: "PNG", key: "Bit depth", value: String(data[8]) })
      entries.push({ group: "PNG", key: "Color type", value: PNG_COLOR_TYPES[data[9]] ?? String(data[9]) })
      entries.push({ group: "PNG", key: "Interlace", value: data[12] ? "Adam7" : "None" })
    } else if (type === "pHYs" && length >= 9) {
      const x = view.getUint32(dataStart)
      const y = view.getUint32(dataStart + 4)
      entries.push({
        group: "PNG",
        key: "Resolution",
        value: data[8] === 1 ? `${Math.round(x * 0.0254)} × ${Math.round(y * 0.0254)} dpi` : `${x} × ${y} px per unit`,
      })
    } else if (type === "sRGB" && length >= 1) {
      entries.push({ group: "PNG", key: "sRGB intent", value: PNG_RENDERING_INTENTS[data[0]] ?? String(data[0]) })
    } else if (type === "gAMA" && length >= 4) {
      entries.push({ group: "PNG", key: "gAMA", value: (view.getUint32(dataStart) / 100000).toFixed(3) })
    } else if (type === "tEXt") {
      const nul = data.indexOf(0)
      if (nul > 0) textEntries.push({ group: "Text chunks", key: truncate(latin1(data.subarray(0, nul)), 80), value: truncate(utf8(data.subarray(nul + 1))) })
    } else if (type === "zTXt") {
      const nul = data.indexOf(0)
      if (nul > 0 && data[nul + 1] === 0) {
        try {
          const inflated = inflateSync(data.subarray(nul + 2))
          textEntries.push({ group: "Text chunks", key: truncate(latin1(data.subarray(0, nul)), 80), value: truncate(utf8(inflated)) })
        } catch {
          // Text comprimit il·legible: se l'omet.
        }
      }
    } else if (type === "iTXt") {
      const parts = splitNulParts(data, 5)
      if (parts) {
        let value = utf8(parts[4])
        if (parts[1][0] === 1) {
          try {
            value = utf8(inflateSync(parts[4]))
          } catch {
            // Text comprimit il·legible: es mostra tal qual.
          }
        }
        const key = parts[2].length > 0 ? `${utf8(parts[3])} (${utf8(parts[2])})` : utf8(parts[0])
        textEntries.push({ group: "Text chunks", key: truncate(key, 80), value: truncate(value) })
      }
    }

    offset = dataStart + length + 4
    if (type === "IEND") break
  }

  const detailed = new Set(["IHDR", "pHYs", "sRGB", "gAMA", "tEXt", "zTXt", "iTXt"])
  for (const [type, count] of chunkCounts) {
    if (detailed.has(type) || type === "IDAT") continue
    if (entries.length + textEntries.length >= MAX_ENTRIES) break
    entries.push({ group: "Chunks", key: type, value: `×${count}` })
  }

  return { format: "PNG", entries: [...entries, ...textEntries] }
}

// --- JPEG / EXIF -------------------------------------------------------------

interface TiffView {
  view: DataView
  little: boolean
  start: number
}

function readTiffShort(t: TiffView, offset: number): number {
  return t.little ? t.view.getUint16(offset, true) : t.view.getUint16(offset, false)
}

function readTiffLong(t: TiffView, offset: number): number {
  return t.little ? t.view.getUint32(offset, true) : t.view.getUint32(offset, false)
}

function readTiffValue(t: TiffView, type: number, count: number, valueField: number, entryOffset: number): string {
  const size = TYPE_SIZES[type] ?? 1
  const total = size * count
  const dataOffset = total <= 4 ? entryOffset + 8 : t.start + valueField
  if (dataOffset < 0 || dataOffset + total > t.view.byteLength) return ""

  if (type === 2) {
    let out = ""
    for (let index = 0; index < count; index += 1) {
      const character = t.view.getUint8(dataOffset + index)
      if (character === 0) break
      out += String.fromCharCode(character)
    }
    return out.trim()
  }
  if (type === 1 || type === 7) {
    const parts: string[] = []
    for (let index = 0; index < Math.min(count, 16); index += 1) parts.push(String(t.view.getUint8(dataOffset + index)))
    return parts.join(" ")
  }
  if (type === 3) {
    const parts: string[] = []
    for (let index = 0; index < Math.min(count, 8); index += 1) parts.push(String(readTiffShort(t, dataOffset + index * 2)))
    return parts.join(" ")
  }
  if (type === 4 || type === 9) {
    const parts: string[] = []
    for (let index = 0; index < Math.min(count, 8); index += 1) {
      const value = t.little ? t.view.getInt32(dataOffset + index * 4, true) : t.view.getInt32(dataOffset + index * 4, false)
      parts.push(String(value))
    }
    return parts.join(" ")
  }
  if (type === 5 || type === 10) {
    const signed = type === 10
    const parts: string[] = []
    for (let index = 0; index < Math.min(count, 4); index += 1) {
      const at = dataOffset + index * 8
      const numerator = signed
        ? t.little ? t.view.getInt32(at, true) : t.view.getInt32(at, false)
        : t.little ? t.view.getUint32(at, true) : t.view.getUint32(at, false)
      const denominator = signed
        ? t.little ? t.view.getInt32(at + 4, true) : t.view.getInt32(at + 4, false)
        : t.little ? t.view.getUint32(at + 4, true) : t.view.getUint32(at + 4, false)
      parts.push(formatRational(numerator, denominator))
    }
    return parts.join(", ")
  }
  if (type === 12) {
    const value = t.little ? t.view.getFloat64(dataOffset, true) : t.view.getFloat64(dataOffset, false)
    return formatRational(value, 1)
  }
  return ""
}

function readGpsCoordinate(t: TiffView, dataOffset: number): number[] {
  const values: number[] = []
  for (let index = 0; index < 3; index += 1) {
    const at = dataOffset + index * 8
    const numerator = t.little ? t.view.getUint32(at, true) : t.view.getUint32(at, false)
    const denominator = t.little ? t.view.getUint32(at + 4, true) : t.view.getUint32(at + 4, false)
    values.push(denominator === 0 ? 0 : numerator / denominator)
  }
  return values
}

function formatDms(values: number[]): string {
  const [degrees, minutes, seconds] = values
  if (!Number.isFinite(degrees)) return ""
  const whole = Math.floor(degrees)
  const restMinutes = (degrees - whole) * 60
  const wholeMinutes = Math.floor(restMinutes)
  const wholeSeconds = (restMinutes - wholeMinutes) * 60
  return `${whole}°${wholeMinutes}'${wholeSeconds.toFixed(2)}"`
}

function parseExifIfd(t: TiffView, ifdOffset: number, names: Record<number, string>, group: string, entries: MetaEntry[], depth: number): void {
  if (depth > 2 || ifdOffset <= 0 || ifdOffset + 2 > t.view.byteLength) return
  const count = readTiffShort(t, ifdOffset)
  if (count > 512) return
  for (let index = 0; index < count && entries.length < MAX_ENTRIES; index += 1) {
    const entryOffset = ifdOffset + 2 + index * 12
    if (entryOffset + 12 > t.view.byteLength) break
    const tag = readTiffShort(t, entryOffset)
    const type = readTiffShort(t, entryOffset + 2)
    const components = readTiffLong(t, entryOffset + 4)
    const valueField = readTiffLong(t, entryOffset + 8)
    const name = names[tag]
    if (!name) continue
    if (tag === 0x8769 || tag === 0x8825) {
      parseExifIfd(t, t.start + valueField, tag === 0x8769 ? EXIF_SUB_TAG_NAMES : GPS_TAG_NAMES, tag === 0x8769 ? "Exif" : "GPS", entries, depth + 1)
      continue
    }
    const raw = readTiffValue(t, type, Math.min(components, 64), valueField, entryOffset)
    if (raw === "") continue
    let value = raw
    if (tag === 0x0112) value = ORIENTATION_NAMES[Number(raw)] ?? raw
    else if (tag === 0x0128) value = RESOLUTION_UNITS[Number(raw)] ?? raw
    else if (tag === 0x8822) value = EXPOSURE_PROGRAMS[Number(raw)] ?? raw
    else if (tag === 0x9207) value = METERING_MODES[Number(raw)] ?? raw
    else if (tag === 0x9209) value = FLASH_VALUES[Number(raw) & 0xff] ?? raw
    else if (tag === 0x829a && raw.includes("/")) value = `${raw} s`
    else if (tag === 0x829d) value = `f/${raw}`
    else if (tag === 0x9000 || tag === 0x8830 || tag === 0xa000) value = raw.replace(/[^\x20-\x7e]/g, "")
    else if (tag === 0x0002 || tag === 0x0004) {
      // Coordenada GPS: tres racionals [graus, minuts, segons] → DMS amb la referencia.
      const size = TYPE_SIZES[type] ?? 1
      const dataOffset = size * components <= 4 ? entryOffset + 8 : t.start + valueField
      const coordinate = readGpsCoordinate(t, dataOffset)
      const refKey = tag === 0x0002 ? "GPSLatitudeRef" : "GPSLongitudeRef"
      const refEntry = entries.find((entry) => entry.group === group && entry.key === refKey)
      const dms = formatDms(coordinate)
      value = dms ? `${dms} ${refEntry?.value ?? ""}`.trim() : raw
    }
    entries.push({ group, key: name, value: truncate(value, 160) })
  }
}

function parseJpegExif(bytes: Uint8Array): MetaEntry[] {
  const entries: MetaEntry[] = []
  let offset = 2
  let tiff: TiffView | undefined

  while (offset + 4 <= bytes.length && entries.length < MAX_ENTRIES) {
    if (bytes[offset] !== 0xff) break
    const marker = bytes[offset + 1]
    if (marker === 0xda || marker === 0xd9) break // SOS / EOI: la resta és dades
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3]
    const segmentStart = offset + 4
    if (offset + 2 + length > bytes.length) break
    if (marker === 0xe1) {
      const isExif =
        bytes[segmentStart] === 0x45 && bytes[segmentStart + 1] === 0x78 && bytes[segmentStart + 2] === 0x69 && bytes[segmentStart + 3] === 0x66 && bytes[segmentStart + 4] === 0
      if (isExif && !tiff) {
        const tiffStart = segmentStart + 6
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        const little = bytes[tiffStart] === 0x49
        const candidate: TiffView = { view, little, start: tiffStart }
        const magic = readTiffShort(candidate, tiffStart + 2)
        if (magic === 0x2a || magic === 0x2b) {
          tiff = candidate
          const ifd0 = tiffStart + readTiffLong(candidate, tiffStart + 4)
          parseExifIfd(candidate, ifd0, EXIF_TAG_NAMES, "Image", entries, 0)
        }
      }
    }
    offset = segmentStart + length - 2
  }

  return entries
}

/**
 * Analitza les metadades d'una imatge (PNG o JPEG). Retorna undefined si el
 * format no té metadades conegudes o no se'n pot llegir cap.
 */
export function parseImageMetadata(bytes: Uint8Array, mime: string): ImageMetadata | undefined {
  const isPng = bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  if (isPng || mime === "image/png") return parsePng(bytes)
  if (isJpeg || mime === "image/jpeg") {
    const entries = parseJpegExif(bytes)
    return { format: "JPEG", entries }
  }
  return undefined
}
