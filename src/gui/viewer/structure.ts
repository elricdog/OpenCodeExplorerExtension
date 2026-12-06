import { inflateSync } from "fflate"

/**
 * Vista d'estructura de binaris coneguts: chunks PNG i seccions ELF.
 * Heurística sobre els bytes carregats (pot ser una càrrega parcial).
 */

export interface StructureEntry {
  offset: number
  label: string
  detail: string
  /** Class per pintar (add/del/nothing): cap. */
  emphasis?: boolean
}

export interface BinaryStructure {
  format: string
  header: string[]
  entries: StructureEntry[]
  /** Els bytes no cobreixen tot el fitxer: l'estructura pot ser incompleta. */
  partial: boolean
}

const MAX_PNG_CHUNKS = 2000
const MAX_ELF_SECTIONS = 500
const MAX_TEXT = 200

function latin1(bytes: Uint8Array): string {
  let out = ""
  for (let index = 0; index < bytes.length; index += 1) out += String.fromCharCode(bytes[index])
  return out
}

function truncate(value: string, limit = MAX_TEXT): string {
  return value.length > limit ? `${value.slice(0, limit)}…` : value
}

// --- PNG ----------------------------------------------------------------------

const PNG_COLOR_TYPES: Record<number, string> = {
  0: "grayscale",
  2: "RGB",
  3: "palette",
  4: "grayscale+alpha",
  6: "RGBA",
}

function parsePngStructure(bytes: Uint8Array, partial: boolean): BinaryStructure | undefined {
  if (bytes.length < 8) return undefined
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const entries: StructureEntry[] = []
  let offset = 8
  let totalData = 0

  while (offset + 8 <= bytes.length && entries.length < MAX_PNG_CHUNKS) {
    const length = view.getUint32(offset)
    if (length > 64 * 1024 * 1024) break
    const type = latin1(bytes.subarray(offset + 4, offset + 8))
    const dataStart = offset + 8
    if (dataStart + length > bytes.length) {
      // Tram final tallat per la càrrega parcial.
      entries.push({ offset, label: type, detail: `${length} bytes (truncated load)`, emphasis: true })
      break
    }
    totalData += length
    let detail = `${length} bytes`
    const data = bytes.subarray(dataStart, dataStart + length)
    if (type === "IHDR" && length >= 13) {
      detail = `${view.getUint32(dataStart)}×${view.getUint32(dataStart + 4)}, ${data[8]}-bit, ${PNG_COLOR_TYPES[data[9]] ?? data[9]}, ${data[12] ? "Adam7" : "none"}`
    } else if (type === "pHYs" && length >= 9) {
      const x = view.getUint32(dataStart)
      const y = view.getUint32(dataStart + 4)
      detail = data[8] === 1 ? `${Math.round(x * 0.0254)}×${Math.round(y * 0.0254)} dpi` : `${x}×${y} px/unit`
    } else if (type === "tEXt") {
      const nul = data.indexOf(0)
      if (nul > 0) detail = `${latin1(data.subarray(0, nul))}: ${truncate(new TextDecoder("utf-8", { fatal: false }).decode(data.subarray(nul + 1)))}`
    } else if (type === "zTXt") {
      const nul = data.indexOf(0)
      if (nul > 0 && data[nul + 1] === 0) {
        try {
          const inflated = inflateSync(data.subarray(nul + 2))
          detail = `${latin1(data.subarray(0, nul))}: ${truncate(new TextDecoder("utf-8", { fatal: false }).decode(inflated))}`
        } catch {
          detail = `${latin1(data.subarray(0, Math.max(nul, 0)))} (compressed, unreadable)`
        }
      }
    }
    entries.push({ offset, label: type, detail, emphasis: type !== "IDAT" })
    offset = dataStart + length + 4
    if (type === "IEND") break
  }

  return {
    format: "PNG",
    header: [`${entries.length} chunks`, `${totalData} bytes of chunk data`],
    entries,
    partial,
  }
}

// --- ELF ----------------------------------------------------------------------

const ELF_TYPES: Record<number, string> = {
  0: "REL (relocatable)",
  1: "REL",
  2: "EXEC",
  3: "DYN (PIE/shared)",
  4: "CORE",
}

const ELF_MACHINES: Record<number, string> = {
  2: "SPARC",
  3: "x86",
  8: "MIPS",
  20: "PowerPC",
  40: "ARM",
  43: "IBM S/390",
  50: "IA-64",
  62: "x86-64",
  183: "AArch64",
  243: "RISC-V",
}

const ELF_SECTION_TYPES: Record<number, string> = {
  0: "NULL",
  1: "PROGBITS",
  2: "SYMTAB",
  3: "STRTAB",
  4: "RELA",
  5: "HASH",
  6: "DYNAMIC",
  7: "NOTE",
  8: "NOBITS",
  9: "REL",
  11: "DYNSYM",
  0x60000000: "LOOS",
  0x6ffffff0: "VERSYM",
  0x6ffffffd: "VERDEF",
  0x6ffffffe: "VERNEED",
  0x70000003: "SHT_GROUP base (user)",
}

function parseElfStructure(bytes: Uint8Array, partial: boolean): BinaryStructure | undefined {
  if (bytes.length < 64) return undefined
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const is64 = bytes[4] === 2
  const little = bytes[5] === 1
  const read16 = (at: number) => (little ? view.getUint16(at, true) : view.getUint16(at, false))
  const read32 = (at: number) => (little ? view.getUint32(at, true) : view.getUint32(at, false))
  const read64 = (at: number) => {
    const low = little ? view.getUint32(at, true) : view.getUint32(at + 4, false)
    const high = little ? view.getUint32(at + 4, true) : view.getUint32(at, false)
    return high * 2 ** 32 + low
  }

  const type = read16(16)
  const machine = read16(18)
  const version = read32(20)
  const entry = is64 ? read64(24) : read32(24)
  const phoff = is64 ? read64(32) : read32(28)
  const shoff = is64 ? read64(40) : read32(32)
  const phentsize = read16(is64 ? 54 : 42)
  const phnum = read16(is64 ? 56 : 44)
  const shentsize = read16(is64 ? 58 : 46)
  const shnum = read16(is64 ? 60 : 48)
  const shstrndx = read16(is64 ? 62 : 50)

  const header = [
    is64 ? "ELF64" : "ELF32",
    little ? "little-endian" : "big-endian",
    ELF_TYPES[type] ?? `type ${type}`,
    ELF_MACHINES[machine] ?? `machine ${machine}`,
    `version ${version}`,
    `entry 0x${entry.toString(16)}`,
    `${phnum} program headers`,
    `${shnum} section headers`,
  ]

  const entries: StructureEntry[] = []

  // Program headers (limitats per la càrrega disponible).
  for (let index = 0; index < phnum && entries.length < MAX_ELF_SECTIONS; index += 1) {
    const at = phoff + index * phentsize
    if (at + phentsize > bytes.length) break
    const pType = read32(at)
    const pOffset = is64 ? read64(at + 8) : read32(at + 4)
    const pVaddr = is64 ? read64(at + 16) : read32(at + 8)
    const pFilesz = is64 ? read64(at + 32) : read32(at + 16)
    const pMemsz = is64 ? read64(at + 40) : read32(at + 20)
    entries.push({
      offset: at,
      label: `PH${index} type ${pType}`,
      detail: `vaddr 0x${pVaddr.toString(16)} · off 0x${pOffset.toString(16)} · filesz ${pFilesz} · memsz ${pMemsz}`,
    })
  }

  // Taula de seccions (noms via .shstrtab).
  let names: Uint8Array | undefined
  if (shstrndx < shnum && shnum > 0) {
    const strAt = shoff + shstrndx * shentsize
    if (strAt + shentsize <= bytes.length) {
      const strOffset = is64 ? read64(strAt + 24) : read32(strAt + 16)
      const strSize = is64 ? read64(strAt + 32) : read32(strAt + 20)
      if (strOffset + strSize <= bytes.length) names = bytes.subarray(strOffset, strOffset + strSize)
    }
  }

  const readName = (nameOffset: number): string => {
    if (!names || nameOffset >= names.length) return `+${nameOffset}`
    let end = nameOffset
    while (end < names.length && names[end] !== 0) end += 1
    return latin1(names.subarray(nameOffset, end)) || `+${nameOffset}`
  }

  for (let index = 0; index < shnum && entries.length < MAX_ELF_SECTIONS; index += 1) {
    const at = shoff + index * shentsize
    if (at + shentsize > bytes.length) {
      entries.push({ offset: at, label: `section ${index}`, detail: "beyond loaded bytes", emphasis: true })
      continue
    }
    const nameOffset = read32(at)
    const secType = read32(at + 4)
    const address = is64 ? read64(at + 16) : read32(at + 12)
    const fileOffset = is64 ? read64(at + 24) : read32(at + 16)
    const size = is64 ? read64(at + 32) : read32(at + 20)
    const typeName = ELF_SECTION_TYPES[secType] ?? (secType >= 0x10000000 && secType <= 0x1ffffffff ? `PROC${(secType & 0x0fffffff).toString(16)}` : secType >= 0x60000000 && secType <= 0x6fffffff ? `OS${(secType & 0x0fffffff).toString(16)}` : `type ${secType}`)
    entries.push({
      offset: at,
      label: readName(nameOffset) || `section ${index}`,
      detail: `${typeName} · addr 0x${address.toString(16)} · off 0x${fileOffset.toString(16)} · size ${size}`,
      emphasis: index === 0 || secType === 1 || secType === 2,
    })
  }

  return { format: "ELF", header, entries, partial }
}

/**
 * Construeix la vista d'estructura segons el tipus màgic detectat.
 * Undefined si el format no té estructura coneguda.
 */
export function parseBinaryStructure(bytes: Uint8Array, magic: string | undefined, fileSize: number): BinaryStructure | undefined {
  const partial = bytes.length < fileSize
  if (magic === "PNG") return parsePngStructure(bytes, partial)
  if (magic === "ELF") return parseElfStructure(bytes, partial)
  return undefined
}
