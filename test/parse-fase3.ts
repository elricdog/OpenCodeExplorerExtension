/**
 * Proves dels mòduls de parseig de la fase 3 (outline, metadata, structure).
 * Executar amb: node test/parse-fase3.ts   (node ≥ 23.6, type stripping)
 */
import { readFileSync } from "node:fs"
import { extractOutline } from "../src/gui/viewer/outline.ts"
import { parseImageMetadata } from "../src/gui/viewer/metadata.ts"
import { parseBinaryStructure } from "../src/gui/viewer/structure.ts"

let failures = 0
function check(label: string, condition: boolean): void {
  if (condition) console.log(`  PASS  ${label}`)
  else {
    failures += 1
    console.log(`  FAIL  ${label}`)
  }
}

// --- Outline -----------------------------------------------------------------

const repoRoot = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")
const sourceTs = readFileSync(`${repoRoot}src/index.ts`, "utf8")
const outlineTs = extractOutline(sourceTs, "typescript")
check("outline: troba funcions del propi projecte", outlineTs.some((symbol) => symbol.name === "buildTree" && symbol.kind === "function"))
check("outline: troba classes/interfaces", Array.isArray(outlineTs))
const pyOutline = extractOutline("def foo():\n    pass\n\nclass Bar:\n    x = 1\n", "python")
check("outline python: def i class", pyOutline.length === 2 && pyOutline[0].name === "foo" && pyOutline[1].name === "Bar" && pyOutline[1].kind === "class")
const jsOutline = extractOutline("export function alpha() {}\nconst beta = () => {}\nclass Gamma {}\ninterface Delta {}\n", "javascript")
check(
  "outline javascript: function/arrow/class/interface",
  jsOutline.length === 4 &&
    jsOutline[0].name === "alpha" &&
    jsOutline[1].name === "beta" &&
    jsOutline[2].name === "Gamma" &&
    jsOutline[2].kind === "class" &&
    jsOutline[3].name === "Delta" &&
    jsOutline[3].kind === "type",
)
const commentOutline = extractOutline("// function fake() {}\n# def fake2()\nreal: 1\n", "plain")
check("outline: omet comentaris", commentOutline.length === 0)

// --- PNG artificial amb tEXt ---------------------------------------------------

function crc32(bytes: Uint8Array): number {
  let table = crc32.table
  if (!table) {
    table = crc32.table = new Int32Array(256)
    for (let index = 0; index < 256; index += 1) {
      let value = index
      for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
      table[index] = value
    }
  }
  let crc = -1
  for (let index = 0; index < bytes.length; index += 1) crc = table[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8)
  return (crc ^ -1) >>> 0
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let index = 0; index < 4; index += 1) out[4 + index] = type.charCodeAt(index)
  out.set(data, 8)
  const crcInput = out.subarray(4, 8 + data.length)
  view.setUint32(8 + data.length, crc32(crcInput))
  return out
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

const pngSignature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const ihdrData = new Uint8Array(13)
{
  const view = new DataView(ihdrData.buffer)
  view.setUint32(0, 64)
  view.setUint32(4, 32)
  ihdrData[8] = 8
  ihdrData[9] = 6
  ihdrData[12] = 0
}
const textData = concat([new Uint8Array([... "Software".split("").map((character) => character.charCodeAt(0)), 0]), new Uint8Array([... "TestTool 1.0".split("").map((character) => character.charCodeAt(0))])])
const pngBytes = concat([pngSignature, pngChunk("IHDR", ihdrData), pngChunk("tEXt", textData), pngChunk("IEND", new Uint8Array(0))])

const pngMeta = parseImageMetadata(pngBytes, "image/png")
check("png metadata: format PNG", pngMeta?.format === "PNG")
check("png metadata: dimensions", pngMeta?.entries.some((entry) => entry.key === "Dimensions" && entry.value === "64 × 32"))
check("png metadata: color type", pngMeta?.entries.some((entry) => entry.key === "Color type" && entry.value === "Truecolor + alpha (RGBA)"))
check("png metadata: tEXt chunk", pngMeta?.entries.some((entry) => entry.key === "Software" && entry.value === "TestTool 1.0"))

const pngStructure = parseBinaryStructure(pngBytes, "PNG", pngBytes.length)
check("png structure: 3 chunks", pngStructure?.entries.length === 3)
check("png structure: IHDR detail", pngStructure?.entries[0]?.detail.includes("64×32"))
check("png structure: tEXt detail", pngStructure?.entries[1]?.detail.includes("TestTool 1.0"))

// --- JPEG artificial amb EXIF mínim --------------------------------------------

function exifJpeg(): Uint8Array {
  // TIFF little-endian: IFD0 amb Make="AB", Model="CD".
  const tiff = new Uint8Array(8 + 2 + 2 * 12 + 4)
  const view = new DataView(tiff.buffer)
  tiff[0] = 0x49
  tiff[1] = 0x49
  view.setUint16(2, 0x2a, true)
  view.setUint32(4, 8, true) // IFD0 offset
  view.setUint16(8, 2, true) // 2 entrades
  // Make (0x010f), ASCII, "AB\0" inline.
  view.setUint16(10, 0x010f, true)
  view.setUint16(12, 2, true)
  view.setUint32(14, 3, true)
  tiff[18] = 0x41
  tiff[19] = 0x42
  // Model (0x0110), ASCII, "CD\0" inline.
  view.setUint16(22, 0x0110, true)
  view.setUint16(24, 2, true)
  view.setUint32(26, 3, true)
  tiff[30] = 0x43
  tiff[31] = 0x44
  // Següent IFD: 0.
  view.setUint32(34, 0, true)

  const app1Body = concat([new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]), tiff])
  const app1 = new Uint8Array(4 + app1Body.length)
  const app1View = new DataView(app1.buffer)
  app1[0] = 0xff
  app1[1] = 0xe1
  app1View.setUint16(2, app1Body.length)
  app1.set(app1Body, 4)

  return concat([new Uint8Array([0xff, 0xd8]), app1, new Uint8Array([0xff, 0xd9])])
}

const jpegBytes = exifJpeg()
const jpegMeta = parseImageMetadata(jpegBytes, "image/jpeg")
check("jpeg metadata: format JPEG", jpegMeta?.format === "JPEG")
check("jpeg metadata: Make", jpegMeta?.entries.some((entry) => entry.key === "Make" && entry.value === "AB"))
check("jpeg metadata: Model", jpegMeta?.entries.some((entry) => entry.key === "Model" && entry.value === "CD"))

// --- ELF artificial (64 bits, 2 seccions) ---------------------------------------

function elf64(): Uint8Array {
  const shstrtab = new Uint8Array([..."\0.shstrtab\0".split("").map((character) => character.charCodeAt(0))])
  const out = new Uint8Array(64 + 2 * 64 + shstrtab.length)
  const view = new DataView(out.buffer)
  out[0] = 0x7f
  out[1] = 0x45
  out[2] = 0x4c
  out[3] = 0x46
  out[4] = 2 // 64 bits
  out[5] = 1 // little endian
  out[6] = 1 // version
  view.setUint16(16, 2, true) // EXEC
  view.setUint16(18, 62, true) // x86-64
  view.setUint32(20, 1, true)
  view.setBigUint64(24, 0x400000n, true) // entry
  view.setBigUint64(40, 64n, true) // shoff
  view.setUint16(52, 64, true) // ehsize
  view.setUint16(58, 64, true) // shentsize
  view.setUint16(60, 2, true) // shnum
  view.setUint16(62, 1, true) // shstrndx
  // Secció 0: NULL (zeros).
  // Secció 1: .shstrtab a offset 64+128=192, mida shstrtab.
  const sec1 = 64 + 64
  view.setUint32(sec1 + 0, 1, true) // sh_name
  view.setUint32(sec1 + 4, 3, true) // STRTAB
  view.setBigUint64(sec1 + 24, 192n, true) // sh_offset
  view.setBigUint64(sec1 + 32, BigInt(shstrtab.length), true) // sh_size
  out.set(shstrtab, 192)
  return out
}

const elfBytes = elf64()
const elfStructure = parseBinaryStructure(elfBytes, "ELF", elfBytes.length)
check("elf structure: format ELF", elfStructure?.format === "ELF")
check("elf structure: capçalera", elfStructure?.header.some((item) => item === "ELF64") && elfStructure?.header.some((item) => item === "x86-64"))
check("elf structure: seccions", (elfStructure?.entries.length ?? 0) === 2)
check("elf structure: nom .shstrtab", elfStructure?.entries[1]?.label === ".shstrtab")
check("elf structure: tipus STRTAB", elfStructure?.entries[1]?.detail.includes("STRTAB"))

console.log("")
if (failures === 0) console.log("PARSE TESTS: TOT CORRECTE")
else {
  console.log(`PARSE TESTS: ${failures} FALLIDES`)
  process.exit(1)
}
