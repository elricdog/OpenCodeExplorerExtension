import { For, Show, createEffect, createSignal, onCleanup } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import { type FsReadBytesResult, type FsStatResult } from "../../rpc.js"
import { formatBytes } from "../opener.js"
import { definition } from "../definition.js"
import { base64ToBytes, toolsRpc } from "./load.js"

interface ZipEntry {
  name: string
  compressed: number
  uncompressed: number
  method: number
  date: string
  directory: boolean
}

const MAX_ENTRIES = 5000
const TAIL_BYTES = 65_557
const MAX_CD_BYTES = 16 * 1024 * 1024

/** Converteix una data/hora DOS (bits empaquetats) a YYYY-MM-DD HH:MM:SS. */
function dosDateToIso(date: number, time: number): string {
  const pad = (value: number) => String(value).padStart(2, "0")
  const year = ((date >> 9) & 0x7f) + 1980
  const month = (date >> 5) & 0x0f
  const day = date & 0x1f
  const hour = time >> 11
  const minute = (time >> 5) & 0x3f
  const second = (time & 0x1f) * 2
  return `${year}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)}:${pad(second)}`
}

/**
 * Visualitzador d'arxius ZIP (i parents: jar/war/apk/aab): llistat del directori
 * central (nom, mides, mètode, data) llegint només la cua i el directori central.
 */
export function ZipViewer(props: { path: string; size: number; mtimeMs?: number }) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  const rpc = toolsRpc(ctx.client)

  const [entries, setEntries] = createSignal<ZipEntry[]>([])
  const [total, setTotal] = createSignal(0)
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<string | undefined>()
  let generation = 0

  onCleanup(() => {
    generation += 1
  })

  createEffect(() => {
    props.path
    const current = ++generation
    setLoading(true)
    setError(undefined)
    setEntries([])
    void (async () => {
      try {
        const stat = (await rpc.fsStat({ path: props.path })) as FsStatResult
        if (current !== generation) return
        if (stat.error || !stat.isFile) {
          setError(stat.error ?? ctx.t("viewer.notFile"))
          setLoading(false)
          return
        }

        // Cua de l'arxiu: conté l'EOCD (i possiblement el locator ZIP64).
        const tailOffset = Math.max(0, stat.size - TAIL_BYTES)
        const tailResult = (await rpc.fsReadBytes({
          path: props.path,
          offset: tailOffset,
          maxBytes: Math.min(stat.size, TAIL_BYTES),
        })) as FsReadBytesResult
        if (current !== generation) return
        if (tailResult.error || !tailResult.data) {
          setError(ctx.t("zip.parseFailed"))
          setLoading(false)
          return
        }
        const tail = base64ToBytes(tailResult.data)
        const tailView = new DataView(tail.buffer as ArrayBuffer, tail.byteOffset, tail.byteLength)
        let eocd = -1
        for (let index = tail.length - 22; index >= 0; index--) {
          if (tailView.getUint32(index, true) === 0x06054b50) {
            eocd = index
            break
          }
        }
        if (eocd < 0) {
          setError(ctx.t("zip.parseFailed"))
          setLoading(false)
          return
        }

        let count = tailView.getUint16(eocd + 10, true)
        let cdSize = tailView.getUint32(eocd + 12, true)
        let cdOffset = tailView.getUint32(eocd + 16, true)

        // ZIP64: el locator (20 bytes abans l'EOCD) porta a l'EOCD de 64 bits.
        if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
          const locator = eocd - 20
          if (locator >= 0 && tailView.getUint32(locator, true) === 0x07064b50) {
            const z64Offset = Number(tailView.getBigUint64(locator + 8, true))
            const z64Result = (await rpc.fsReadBytes({
              path: props.path,
              offset: z64Offset,
              maxBytes: 56,
            })) as FsReadBytesResult
            if (current !== generation) return
            if (!z64Result.error && z64Result.data) {
              const z64 = base64ToBytes(z64Result.data)
              const z64View = new DataView(z64.buffer as ArrayBuffer, z64.byteOffset, z64.byteLength)
              if (z64View.getUint32(0, true) === 0x06064b50) {
                count = Number(z64View.getBigUint64(32, true))
                cdSize = Number(z64View.getBigUint64(40, true))
                cdOffset = Number(z64View.getBigUint64(48, true))
              }
            }
          }
        }
        if (cdSize === 0xffffffff || cdOffset === 0xffffffff) {
          setError(ctx.t("zip.unsupported"))
          setLoading(false)
          return
        }

        // Directori central.
        const cdResult = (await rpc.fsReadBytes({
          path: props.path,
          offset: cdOffset,
          maxBytes: Math.min(cdSize, MAX_CD_BYTES),
        })) as FsReadBytesResult
        if (current !== generation) return
        if (cdResult.error || !cdResult.data) {
          setError(ctx.t("zip.parseFailed"))
          setLoading(false)
          return
        }
        const cd = base64ToBytes(cdResult.data)
        const cdView = new DataView(cd.buffer as ArrayBuffer, cd.byteOffset, cd.byteLength)
        const decoder = new TextDecoder()
        const list: ZipEntry[] = []
        let position = 0
        while (position + 46 <= cd.length && list.length < MAX_ENTRIES) {
          if (cdView.getUint32(position, true) !== 0x02014b50) break
          const method = cdView.getUint16(position + 10, true)
          const modTime = cdView.getUint16(position + 12, true)
          const modDate = cdView.getUint16(position + 14, true)
          let compressed = cdView.getUint32(position + 20, true)
          let uncompressed = cdView.getUint32(position + 24, true)
          const nameLength = cdView.getUint16(position + 28, true)
          const extraLength = cdView.getUint16(position + 30, true)
          const commentLength = cdView.getUint16(position + 32, true)

          // Camps ZIP64 a l'extra field (0x0001) quan valen 0xFFFFFFFF.
          if (compressed === 0xffffffff || uncompressed === 0xffffffff) {
            let extraPosition = position + 46 + nameLength
            const extraEnd = extraPosition + extraLength
            while (extraPosition + 4 <= extraEnd) {
              const headerId = cdView.getUint16(extraPosition, true)
              const dataSize = cdView.getUint16(extraPosition + 2, true)
              if (headerId === 0x0001) {
                let valuePosition = extraPosition + 4
                if (uncompressed === 0xffffffff && valuePosition + 8 <= extraEnd) {
                  uncompressed = Number(cdView.getBigUint64(valuePosition, true))
                  valuePosition += 8
                }
                if (compressed === 0xffffffff && valuePosition + 8 <= extraEnd) {
                  compressed = Number(cdView.getBigUint64(valuePosition, true))
                  valuePosition += 8
                }
                break
              }
              extraPosition += 4 + dataSize
            }
          }

          const name = decoder.decode(cd.subarray(position + 46, position + 46 + nameLength))
          list.push({
            name,
            compressed,
            uncompressed,
            method,
            date: dosDateToIso(modDate, modTime),
            directory: name.endsWith("/"),
          })
          position += 46 + nameLength + extraLength + commentLength
        }
        if (current !== generation) return
        setEntries(list)
        setTotal(count)
        setLoading(false)
      } catch {
        if (current !== generation) return
        setError(ctx.t("zip.parseFailed"))
        setLoading(false)
      }
    })()
  })

  return (
    <div class="pt-zip">
      <div class="pt-toolbar pt-toolbar-sub">
        <Show when={!loading() && !error()}>
          <span class="pt-viewer-meta">{ctx.t("zip.entries", { count: total() })}</span>
          <Show when={entries().length < total()}>
            <span class="pt-viewer-meta">
              {ctx.t("table.truncated", { shown: entries().length, total: total() })}
            </span>
          </Show>
        </Show>
        <Show when={error()}>
          <span class="pt-viewer-warning">{error()}</span>
        </Show>
      </div>
      <Show when={loading()}>
        <div class="pt-loading">
          <ui.Loader size="large" />
        </div>
      </Show>
      <Show when={!loading() && !error()}>
        <div class="pt-table-scroll">
          <table class="pt-table-grid">
            <thead>
              <tr>
                <th>{ctx.t("zip.name")}</th>
                <th>{ctx.t("zip.size")}</th>
                <th>{ctx.t("zip.compressed")}</th>
                <th>{ctx.t("zip.method")}</th>
                <th>{ctx.t("zip.date")}</th>
              </tr>
            </thead>
            <tbody>
              <For each={entries()}>
                {(entry) => (
                  <tr>
                    <td title={entry.name}>
                      <Show when={entry.directory}>
                        <ui.Icon name="folder" size="small" />
                      </Show>
                      {entry.name}
                    </td>
                    <td>{formatBytes(entry.uncompressed, ctx.locale.locale())}</td>
                    <td>{formatBytes(entry.compressed, ctx.locale.locale())}</td>
                    <td>
                      {entry.method === 0 ? ctx.t("zip.stored") : entry.method === 8 ? ctx.t("zip.deflated") : String(entry.method)}
                    </td>
                    <td>{entry.date}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
    </div>
  )
}
