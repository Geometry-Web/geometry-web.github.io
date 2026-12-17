// AssemblyScript. Rebuild from the repository root with
// npx --yes --package=assemblyscript@0.28.8 asc tools/level-scan.ts -o assets/scripts/platform/level-scan.wasm --runtime stub --optimize --noAssert
//
// The worker provides one contiguous scratch region. Numeric keys and IDs
// are interned by byte offset. Report each spelling in encounter order.
@external('codec', 'record')
declare function record(start: usize, length: usize, isId: bool): bool

const seenKeys: usize = 65536
const seenIDs: usize = seenKeys + 65536
export function input(): usize { return seenIDs + 65536 }

export function delimiters(end: usize): u32 {
  let n: u32 = 0
  for (let p = input(); p < end; p++) {
    if (load<u8>(p) == 59 && ++n > 300001) break
  }
  return n
}

// Only intern canonical unsigned decimal tokens. Preserve e.g. 01 and
// namespaced IDs by taking the slower string path for them.
function token(from: usize, to: usize): u32 {
  if (to <= from || to - from > 5 || (load<u8>(from) == 48 && to - from > 1)) return 65536
  let n: u32 = 0
  while (from < to) {
    const d = <u32>load<u8>(from++) - 48
    if (d > 9) return 65536
    n = 10 * n + d
  }
  return n
}

function first(table: usize, index: u32): bool {
  if (index >= 65536) return true
  if (load<u8>(table + index)) return false
  store<u8>(table + index, 1)
  return true
}

// Use a single rounded division of exactly represented integers. Exponents,
// whitespace, very long decimals and other JS number forms use the JS parser.
function coordinate(start: usize, end: usize): f64 {
  if (start == end || end - start > 15) return NaN
  const negative = load<u8>(start) == 45
  if (negative) start++
  if (start == end) return NaN
  let value: f64 = 0
  let scale: f64 = 1
  let fractional = false
  while (start < end) {
    const ch = load<u8>(start++)
    const digit = <u32>ch - 48
    if (digit < 10) {
      value = 10 * value + <f64>digit
      if (fractional) scale *= 10
    } else if (ch == 46 && !fractional && start < end) {
      fractional = true
    } else return NaN
  }
  value /= scale
  if (value > 1e12) return NaN
  return negative ? -value : value
}

@inline
function xAt(indices: usize, i: u32, points: usize): f64 {
  const index = load<u32>(indices + (i << 2))
  return load<f64>(points + (index << 4))
}

// Stable bottom-up merge on row indices. Preserve editor order for ties.
function sortByX(points: usize, indices: usize, n: u32): void {
  let src = indices, dst = indices + (n << 2)
  for (let width: u32 = 1; width < n; width <<= 1) {
    for (let left: u32 = 0; left < n; left += width * 2) {
      let a = left
      const mid = min(left + width, n)
      let b = mid
      const right = min(mid + width, n)
      let out = left
      while (a < mid && b < right) {
        const pick = xAt(src, a, points) <= xAt(src, b, points) ? a++ : b++
        store<u32>(dst + (out++ << 2), load<u32>(src + (pick << 2)))
      }
      if (a < mid) memory.copy(dst + (out << 2), src + (a << 2), (mid - a) << 2)
      if (b < right) memory.copy(dst + (out << 2), src + (b << 2), (right - b) << 2)
    }
    const temp = src
    src = dst
    dst = temp
  }
  if (src != indices) memory.copy(indices, src, n << 2)
}

// The input includes a sentinel ';'. The caller reserves 16 bytes of
// coordinates and 8 bytes of sort space per row for previews. Passing 0
// skips constructing a preview index for gameplay. Return -1 for any input
// needing the full JS grammar, including detailed validation messages.
export function scan(p: usize, end: usize, points: usize, indices: usize): i32 {
  memory.fill(seenKeys, 0, 131072)
  let n: u32 = 0
  let row: u32 = 0
  let sorted = true
  let previous: f64 = -Infinity
  while (p <= end) {
    const start = p
    let idStart: usize = 0, idEnd: usize = 0
    let x: f64 = 0, y: f64 = 0
    while (load<u8>(p) != 59) {
      const k = p
      while (load<u8>(p) != 44) {
        if (load<u8>(p) == 59) return -1
        p++
      }
      const key = token(k, p)
      if (first(seenKeys, key) && !record(k, p - k, false)) return -1
      const from = ++p
      while (load<u8>(p) != 44 && load<u8>(p) != 59) p++
      if (key == 1) {
        idStart = from
        idEnd = p
      } else if (key == 2 || key == 3) {
        const value = coordinate(from, p)
        if (isNaN(value)) return -1
        if (key == 2) x = value
        else y = value
      }
      if (load<u8>(p) == 44) p++
    }
    if (p != start) {
      if (p - start > 1048576 || !idStart) return -1
      if (first(seenIDs, token(idStart, idEnd)) && !record(idStart, idEnd - idStart, true)) return -1
      if (indices) {
        if (previous > x) sorted = false
        previous = x
        store<u32>(indices + (n << 2), row)
      }
      n++
    }
    if (indices) {
      store<f64>(points + (row << 4), x)
      store<f64>(points + (row << 4) + 8, y)
    }
    row++
    p++
  }
  if (!sorted) sortByX(points, indices, n)
  return <i32>n
}
