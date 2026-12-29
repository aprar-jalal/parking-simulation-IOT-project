// Every card number has its own fixed colour: the same card gives the same colour
// for every user, on every device, before and after a refresh.
//
// The card number becomes a code (0..1079), the code becomes a colour.
// The "state" query in Node-RED calculates the SAME code in SQL, so the website can colour
// parked cars without ever receiving somebody else's card number. Change both together!
const TONES = [[70, 42], [85, 60], [55, 27]] // [saturation %, lightness %]

export function cardCode(uid) {
  const s = String(uid ?? '').trim().toUpperCase()
  if (!s) return null
  let sum = 0
  for (let i = 0; i < s.length; i++) sum += s.charCodeAt(i) * (i + 1) * (i + 1 + 7)
  return sum % 1080
}

export function codeColor(code) {
  if (code == null) return '#b8bec6' // no card known for this car: grey
  const [s, l] = TONES[Math.floor(code / 360)]
  return `hsl(${code % 360}, ${s}%, ${l}%)`
}
