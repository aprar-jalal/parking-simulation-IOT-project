import * as THREE from 'three'
import { SPOTS } from '../config'
import { codeColor } from '../cardColor'

// Plain three.js, kept outside React: React tells the scene WHAT happened
// (setSpot, gateEvent ...), the scene decides HOW to show and animate it.

const STATUS_COLOR = { free: 0x37d67a, occupied: 0xff5a4d, unknown: 0xf2b84b }
const ROAD_Z = 2.4 // cars drive along this line
const GATE_X = -8.6 // barrier position
const READER_X = -10.2 // where a car stops to tap the card
const INSIDE_X = -6.4 // first point inside the lot
const EXIT_X = 12 // cars leave the lot on the right (one-way lot)
const SLOT_Z = -1.3
const FIRST_SLOT_X = -4.6
const SLOT_STEP = 2.8
const FIND_SPOT_MS = 120000 // time to find a spot after the gate, same 2 minutes as Node-RED

// ---------- small procedural textures (no image files needed) ----------
function noiseTexture(base, spread, dots, size = 256, repeat = 8) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')
  g.fillStyle = base
  g.fillRect(0, 0, size, size)
  for (let i = 0; i < dots; i++) {
    const v = Math.floor(Math.random() * spread)
    g.fillStyle = `rgba(${v},${v},${v},${0.08 + Math.random() * 0.12})`
    g.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 2, 1 + Math.random() * 2)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(repeat, repeat)
  t.anisotropy = 4
  return t
}

function windowsTexture() {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 256
  const g = c.getContext('2d')
  g.fillStyle = '#c9c2b4'
  g.fillRect(0, 0, 512, 256)
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 12; col++) {
      g.fillStyle = Math.random() < 0.2 ? '#f3d98b' : '#3b4a5a'
      g.fillRect(14 + col * 41, 20 + row * 58, 28, 36)
    }
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function textTexture(text, { w = 256, h = 128, font = '600 72px system-ui, sans-serif', color = '#ffffff', bg = null } = {}) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h) }
  g.fillStyle = color
  g.font = font
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, w / 2, h / 2 + 4)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export default class ParkingScene {
  constructor(container) {
    this.container = container
    this.cars = []
    this.slots = {}
    this.gateOpen = false
    this.tagCar = null
    this.owners = {} // spot -> colour code of the card that parked there (from Node-RED)

    // ---------- renderer ----------
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    container.appendChild(this.renderer.domElement)

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0xa9c4dc)
    this.scene.fog = new THREE.Fog(0xa9c4dc, 45, 95)

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200)
    this.orbit = { th: -0.42, ph: 0.9, r: 25, target: new THREE.Vector3(-3, 0, 0.6) }
    this.placeCamera()

    // ---------- light: sky + sun with soft shadows ----------
    this.scene.add(new THREE.HemisphereLight(0xdbe8f5, 0x4a5a3a, 1.6))
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.6)
    sun.position.set(14, 22, 10)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.camera.left = -26
    sun.shadow.camera.right = 26
    sun.shadow.camera.top = 20
    sun.shadow.camera.bottom = -20
    sun.shadow.bias = -0.0004
    sun.shadow.normalBias = 0.02
    this.scene.add(sun)

    // floating label above a car (HTML, so it stays sharp)
    this.tagEl = document.createElement('div')
    this.tagEl.className = 'scene-tag'
    this.tagEl.hidden = true
    container.appendChild(this.tagEl)

    this.materials = {
      asphalt: new THREE.MeshStandardMaterial({ map: noiseTexture('#3b3f45', 255, 9000, 256, 10), roughness: 0.95 }),
      grass: new THREE.MeshStandardMaterial({ map: noiseTexture('#5d7d3f', 120, 12000, 256, 18), roughness: 1 }),
      concrete: new THREE.MeshStandardMaterial({ color: 0xb9b6ae, roughness: 0.9 }),
      paint: new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.7 }),
      yellow: new THREE.MeshStandardMaterial({ color: 0xe8c14a, roughness: 0.7 }),
      metal: new THREE.MeshStandardMaterial({ color: 0x9aa4ad, roughness: 0.4, metalness: 0.6 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x23272d, roughness: 0.6 }),
      tyre: new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.9 }),
      rim: new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.3, metalness: 0.8 }),
      glass: new THREE.MeshStandardMaterial({ color: 0x1b2633, roughness: 0.1, metalness: 0.5 }),
      head: new THREE.MeshStandardMaterial({ color: 0xfff6d8, emissive: 0xfff2c0, emissiveIntensity: 0.6 }),
      tail: new THREE.MeshStandardMaterial({ color: 0xa31212, emissive: 0xc0281e, emissiveIntensity: 0.5 }),
      bark: new THREE.MeshStandardMaterial({ color: 0x5b4330, roughness: 1 }),
      leaves: new THREE.MeshStandardMaterial({ color: 0x3f6b2f, roughness: 1, flatShading: true }),
    }

    this.buildWorld()
    this.buildLot()
    this.buildGate()
    this.bindControls()

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()

    this.timer = new THREE.Timer()
    this.renderer.setAnimationLoop(() => this.frame())
  }

  // ================= helpers =================
  mesh(geo, mat, x, y, z, parent, shadow = true) {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.castShadow = shadow
    m.receiveShadow = true
    ;(parent || this.scene).add(m)
    return m
  }

  box(w, h, d, mat, x, y, z, parent, shadow = true) {
    return this.mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z, parent, shadow)
  }

  flat(w, d, mat, x, y, z) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat)
    m.rotation.x = -Math.PI / 2
    m.position.set(x, y, z)
    m.receiveShadow = true
    this.scene.add(m)
    return m
  }

  // ================= surroundings =================
  buildWorld() {
    const M = this.materials
    this.flat(160, 120, M.grass, 0, -0.02, 0)

    // main road along the lot (entry on the left, exit on the right)
    this.flat(70, 3.6, M.asphalt, 0, 0, ROAD_Z)
    for (let x = -34; x < 34; x += 2.2) this.flat(1.1, 0.12, M.paint, x, 0.012, ROAD_Z)
    // sidewalk + curb in front of the road
    this.box(70, 0.16, 1.6, M.concrete, 0, 0.08, ROAD_Z + 2.6, null, false)

    // university building behind the lot
    const tex = windowsTexture()
    const front = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 })
    const plain = new THREE.MeshStandardMaterial({ color: 0xc9c2b4, roughness: 0.9 })
    const b = this.box(26, 7, 6, [plain, plain, plain, plain, front, plain], -1, 3.5, -11)
    b.castShadow = true
    this.box(26.6, 0.4, 6.6, M.concrete, -1, 7.2, -11)
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(7, 1.1),
      new THREE.MeshBasicMaterial({ map: textTexture('Faculty of Engineering', { w: 768, h: 120, font: '600 64px system-ui, sans-serif', color: '#ffffff', bg: '#1d3f66' }) }),
    )
    sign.position.set(-1, 6.2, -7.99)
    this.scene.add(sign)

    // trees and street lamps
    const trees = [[-16, -5], [-13, -6.5], [8.5, -5.5], [11.5, -4.5], [-22, 9], [14, 9.5], [18, 7], [14, -2], [-19, -2]]
    trees.forEach(([x, z], i) => this.tree(x, z, 0.85 + (i % 3) * 0.15))
    ;[[-14, -3.6], [4.2, -3.6]].forEach(([x, z]) => this.lamp(x, z))
  }

  tree(x, z, s) {
    const M = this.materials
    const g = new THREE.Group()
    g.position.set(x, 0, z)
    g.scale.setScalar(s)
    this.mesh(new THREE.CylinderGeometry(0.14, 0.2, 1.8, 8), M.bark, 0, 0.9, 0, g)
    this.mesh(new THREE.IcosahedronGeometry(1.1, 0), M.leaves, 0, 2.3, 0, g)
    this.mesh(new THREE.IcosahedronGeometry(0.8, 0), M.leaves, 0.35, 3.0, 0.15, g)
    this.mesh(new THREE.IcosahedronGeometry(0.7, 0), M.leaves, -0.4, 2.8, -0.2, g)
    this.scene.add(g)
  }

  lamp(x, z) {
    const M = this.materials
    this.box(0.12, 4.2, 0.12, M.metal, x, 2.1, z)
    this.box(0.1, 0.1, 1.2, M.metal, x, 4.15, z + 0.55)
    const head = this.box(0.5, 0.12, 0.3, M.dark, x, 4.08, z + 1.1)
    head.add(new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.22), new THREE.MeshBasicMaterial({ color: 0xfff3c4 })))
    head.children[0].rotation.x = Math.PI / 2
    head.children[0].position.y = -0.065
  }

  // ================= the parking lot =================
  buildLot() {
    const M = this.materials
    const n = SPOTS.length
    const left = GATE_X + 0.6
    const right = FIRST_SLOT_X + (n - 1) * SLOT_STEP + 3.4
    const w = right - left
    const cx = (left + right) / 2

    // lot surface + curbs around it (open towards the road)
    this.flat(w, 5.6, M.asphalt, cx, 0.005, -0.8)
    this.box(w + 0.3, 0.18, 0.25, M.concrete, cx, 0.09, -3.7)
    this.box(0.25, 0.18, 5.6, M.concrete, left - 0.12, 0.09, -0.85)
    this.box(0.25, 0.18, 5.6, M.concrete, right + 0.12, 0.09, -0.85)

    // overhead gantry that carries one ultrasonic sensor per spot
    const beamX = FIRST_SLOT_X + ((n - 1) * SLOT_STEP) / 2
    const beamLen = (n - 1) * SLOT_STEP + 3
    this.box(0.16, 3.2, 0.16, M.metal, beamX - beamLen / 2, 1.6, -3.5)
    this.box(0.16, 3.2, 0.16, M.metal, beamX + beamLen / 2, 1.6, -3.5)
    this.box(beamLen, 0.14, 0.14, M.metal, beamX, 3.2, -3.5)

    SPOTS.forEach((id, i) => {
      const x = FIRST_SLOT_X + i * SLOT_STEP
      // painted bay lines + wheel stop
      this.flat(0.1, 3.4, M.paint, x - SLOT_STEP / 2, 0.012, SLOT_Z)
      if (i === n - 1) this.flat(0.1, 3.4, M.paint, x + SLOT_STEP / 2, 0.012, SLOT_Z)
      this.box(1.4, 0.12, 0.22, M.yellow, x, 0.06, SLOT_Z - 1.35)

      // number painted on the ground
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(1.0, 0.5),
        new THREE.MeshBasicMaterial({ map: textTexture(id, { color: '#f2f2ee' }), transparent: true, depthWrite: false }),
      )
      label.rotation.x = -Math.PI / 2
      label.position.set(x, 0.015, SLOT_Z + 1.25)
      this.scene.add(label)

      // soft coloured glow on the bay = what the sensor says
      const glow = new THREE.Mesh(
        new THREE.PlaneGeometry(SLOT_STEP - 0.3, 3.2),
        new THREE.MeshBasicMaterial({ color: STATUS_COLOR.unknown, transparent: true, opacity: 0.16, depthWrite: false }),
      )
      glow.rotation.x = -Math.PI / 2
      glow.position.set(x, 0.014, SLOT_Z)
      this.scene.add(glow)

      // sensor box on an arm, with a status LED and a faint "sound" cone
      this.box(0.1, 0.1, 2.2, M.metal, x, 3.2, -2.45)
      this.box(0.5, 0.18, 0.28, M.dark, x, 3.08, SLOT_Z)
      const led = this.mesh(new THREE.SphereGeometry(0.07, 12, 12),
        new THREE.MeshStandardMaterial({ color: STATUS_COLOR.unknown, emissive: STATUS_COLOR.unknown, emissiveIntensity: 1.5 }),
        x + 0.18, 3.0, SLOT_Z + 0.15, null, false)
      const geo = new THREE.ConeGeometry(0.8, 2.95, 24, 1, true)
      geo.translate(0, -1.475, 0)
      const cone = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: STATUS_COLOR.unknown, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false,
      }))
      cone.position.set(x, 3.0, SLOT_Z)
      this.scene.add(cone)

      this.slots[id] = { id, x, z: SLOT_Z, status: 'unknown', glow, led, cone, car: null }
    })

    // "P" parking sign at the entrance
    this.box(0.08, 2.2, 0.08, M.metal, left - 0.6, 1.1, -3.2)
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7),
      new THREE.MeshBasicMaterial({ map: textTexture('P', { w: 128, h: 128, font: '800 96px system-ui', color: '#fff', bg: '#1f5fbf' }) }))
    p.position.set(left - 0.6, 2.4, -3.15)
    this.scene.add(p)
  }

  buildGate() {
    const M = this.materials
    const side = ROAD_Z - 1.6 // lot side of the road = the driver's side
    // booth with a dark window
    this.box(1.2, 2.2, 1.2, M.concrete, GATE_X - 1.2, 1.1, side - 1.1)
    this.box(1.22, 0.7, 0.9, M.glass, GATE_X - 1.2, 1.5, side - 1.1)
    this.box(1.4, 0.12, 1.4, M.dark, GATE_X - 1.2, 2.26, side - 1.1)

    // barrier post + arm (red/white) reaching across the road
    this.box(0.35, 1.05, 0.35, M.dark, GATE_X, 0.52, side)
    this.arm = new THREE.Group()
    this.arm.position.set(GATE_X, 0.95, side)
    this.scene.add(this.arm)
    const white = new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.5 })
    const red = new THREE.MeshStandardMaterial({ color: 0xd23a2e, roughness: 0.5 })
    for (let j = 0; j < 6; j++) this.box(0.09, 0.09, 0.55, j % 2 ? red : white, 0, 0, 0.3 + j * 0.55, this.arm)
    this.lampLight = this.mesh(new THREE.SphereGeometry(0.1, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0xff5a4d, emissive: 0xff5a4d, emissiveIntensity: 1.6 }),
      GATE_X, 1.13, side, null, false)
    // stop line
    this.flat(0.18, 3.4, M.paint, GATE_X - 0.4, 0.013, ROAD_Z)

    // card reader on a short post, at the driver's window
    this.box(0.1, 1.1, 0.1, M.metal, READER_X, 0.55, side + 0.1)
    this.box(0.3, 0.42, 0.12, M.dark, READER_X, 1.25, side + 0.13)
    this.readerLight = this.mesh(new THREE.SphereGeometry(0.05, 10, 10),
      new THREE.MeshStandardMaterial({ color: 0x33475b, emissive: 0x000000 }), READER_X, 1.38, side + 0.2, null, false)
  }

  // ================= cars =================
  // code: colour code of the card (see cardColor.js), null = no card known
  makeCar(code, plate) {
    const M = this.materials
    const g = new THREE.Group()
    const paint = new THREE.MeshPhysicalMaterial({ color: codeColor(code), roughness: 0.35, metalness: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.2 })
    const W = 0.98

    // body: a side profile (length along x, height along y) extruded to the car's width
    const profile = (pts) => {
      const shape = new THREE.Shape()
      shape.moveTo(pts[0][0], pts[0][1])
      pts.slice(1).forEach(([px, py]) => shape.lineTo(px, py))
      shape.closePath()
      return shape
    }
    const extrude = (pts, width, mat) => {
      const geo = new THREE.ExtrudeGeometry(profile(pts), { depth: width, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 2 })
      geo.translate(0, 0, -width / 2)
      geo.rotateY(-Math.PI / 2) // length now points forward (+z)
      return this.mesh(geo, mat, 0, 0, 0, g)
    }
    extrude([[-1.08, 0.24], [-1.1, 0.52], [-0.92, 0.62], [-0.5, 0.66], [0.55, 0.66], [1.02, 0.58], [1.1, 0.44], [1.08, 0.24]], W, paint)
    extrude([[-0.62, 0.64], [-0.38, 0.98], [0.3, 0.98], [0.6, 0.64]], W - 0.1, M.glass)
    extrude([[-0.5, 0.95], [-0.36, 1.02], [0.28, 1.02], [0.36, 0.95]], W - 0.14, paint) // roof

    // wheels with rims
    ;[[-0.52, 0.68], [0.52, 0.68], [-0.52, -0.66], [0.52, -0.66]].forEach(([x, z]) => {
      const tyre = this.mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.18, 18), M.tyre, x, 0.23, z, g)
      tyre.rotation.z = Math.PI / 2
      const rim = this.mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.19, 12), M.rim, x, 0.23, z, g, false)
      rim.rotation.z = Math.PI / 2
    })
    // lights
    ;[-0.32, 0.32].forEach((x) => {
      this.box(0.22, 0.08, 0.04, M.head, x, 0.5, 1.14, g, false)
      this.box(0.22, 0.08, 0.04, M.tail, x, 0.5, -1.13, g, false)
    })

    this.scene.add(g)
    // byCard: came in through the gate with a card -> it also drives out when it leaves
    const car = { g, paint, path: [], wait: 0, speed: 4.5, pending: false, byCard: false, bornAt: performance.now() }
    if (plate) this.addPlate(car, plate) // only the signed-in user's own car gets a readable plate
    this.cars.push(car)
    return car
  }

  addPlate(car, plate) {
    if (car.plate) return
    car.plate = plate
    const tex = textTexture(plate, { w: 256, h: 64, font: '700 44px system-ui, sans-serif', color: '#111', bg: '#f4f4f0' })
    const front = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.12), new THREE.MeshBasicMaterial({ map: tex }))
    front.position.set(0, 0.34, 1.15)
    car.g.add(front)
    const back = front.clone()
    back.position.z = -1.15
    back.rotation.y = Math.PI
    car.g.add(back)
  }

  // after a page reload while my car is still finding a spot: show it waiting just inside the gate
  showWaiting(plate, code) {
    if (this.cars.some((c) => c.plate === plate)) return // my car is already in the scene: never draw it twice
    const car = this.makeCar(code, plate)
    car.g.position.set(INSIDE_X, 0, ROAD_Z)
    car.g.rotation.y = Math.PI / 2
    car.pending = true
    car.byCard = true
  }

  // after a page reload: show my plate on the car that is parked in my spot
  markMine(spot, plate, code) {
    this.mine = spot && plate ? { spot, plate, code } : null // remembered for cars placed later
    const slot = this.slots[spot]
    if (!slot || !slot.car || !plate) return
    this.addPlate(slot.car, plate)
    // a car that drove in through the gate keeps the colour it came with;
    // only a car placed by the sensor (page reload) still has to get my colour
    if (!slot.car.byCard) slot.car.paint.color.set(codeColor(code))
    slot.car.byCard = true
  }

  // who is parked where, as Node-RED knows it: { P1: colour code or null }. Same colours for every user.
  setOwners(owners) {
    for (const [id, code] of Object.entries(owners)) {
      const slot = this.slots[id]
      if (!slot || code == null) continue
      this.owners[id] = code
      if (!slot.car) continue
      slot.car.paint.color.set(codeColor(code))
      slot.car.byCard = true
    }
  }

  // three.js does not clean up by itself: give shapes, materials and textures back to the graphics card
  free(root, keep = new Set()) {
    root.traverse((o) => {
      if (o.geometry) o.geometry.dispose()
      if (o.isLight) o.dispose()
      for (const m of o.material ? [o.material].flat() : []) {
        if (keep.has(m)) continue
        if (m.map) m.map.dispose()
        m.dispose()
      }
    })
  }

  removeCar(car) {
    this.scene.remove(car.g)
    this.free(car.g, new Set(Object.values(this.materials))) // the other cars still use the shared materials
    this.cars = this.cars.filter((c) => c !== car)
    if (this.tagCar === car) this.showTag(null)
  }

  driveIntoSlot(car, slot) {
    car.pending = false
    car.leftSlot = null
    slot.car = car
    car.speed = 3.5
    car.path = [
      { x: slot.x - 0.9, z: ROAD_Z },
      { x: slot.x, z: ROAD_Z - 1.4 },
      { x: slot.x, z: slot.z + 0.15 },
    ]
  }

  // ================= public API (called from React) =================
  // how many cars are driving right now (not parked, not waiting)
  movingCars() {
    return this.cars.filter((c) => c.path.length > 0).length
  }

  placeParked(slot) {
    // my own spot (known from Node-RED): my colour, my plate
    if (this.mine && this.mine.spot === slot.id) {
      const car = this.makeCar(this.mine.code, this.mine.plate)
      car.byCard = true
      car.g.position.set(slot.x, 0, slot.z + 0.15)
      car.g.rotation.y = Math.PI
      slot.car = car
      return car
    }
    const code = this.owners[slot.id] ?? null
    const car = this.makeCar(code)
    car.byCard = code != null
    car.g.position.set(slot.x, 0, slot.z + 0.15)
    car.g.rotation.y = Math.PI
    slot.car = car
    return car
  }

  // the bay, the sensor light and its cone show the status (yellow = we don't know)
  paintSlot(slot) {
    const color = (!this.stale && STATUS_COLOR[slot.status]) || STATUS_COLOR.unknown
    slot.glow.material.color.set(color)
    slot.cone.material.color.set(color)
    slot.led.material.color.set(color)
    slot.led.material.emissive.set(color)
  }

  /** Sensors or broker offline: the cars stay where they were last seen, but no bay is shown as free or occupied. */
  setStale(stale) {
    this.stale = stale
    for (const slot of Object.values(this.slots)) this.paintSlot(slot)
  }

  /**
   * A spot changed. instant = just show the result (page opening, catching up, busy lot);
   * otherwise animate a car driving in or out.
   */
  setSpot(id, status, instant = false) {
    const slot = this.slots[id]
    if (!slot) return null
    const before = slot.status
    slot.status = status
    this.paintSlot(slot)
    if (status === 'free') delete this.owners[id] // the next car is somebody else's

    // a busy lot: don't queue up animations, show what is true now
    if (this.movingCars() >= 3) instant = true

    if (instant) {
      slot.reservedUntil = 0
      if (status === 'occupied') {
        // the car waiting inside takes the spot (not when the page just opened: then we don't know whose car it is)
        const waiting = before === 'free' && !slot.car && this.cars.find((c) => c.pending)
        if (waiting) { waiting.pending = false; slot.car = waiting }
        if (!slot.car) this.placeParked(slot)
        else { // a car still on its way in: put it in place
          slot.car.path = []
          slot.car.g.position.set(slot.x, 0, slot.z + 0.15)
          slot.car.g.rotation.y = Math.PI
        }
      } else if (status === 'free' && slot.car) { // unknown = sensor fault: the car stays where it was
        this.removeCar(slot.car)
        slot.car = null
      }
      return null
    }

    if (slot.reservedUntil) {
      // a car from the website is already parked here and waits for the sensor to confirm it
      if (status === 'occupied') slot.reservedUntil = 0
      else return null
    }

    if (status === 'occupied' && !slot.car) {
      // only a car that came in with a card drives into the spot;
      // any other car the sensor sees just appears there
      const car = this.cars.find((c) => c.pending)
        // the sensor lost the car for a moment (free -> occupied): the same car comes back, not a new one
        || this.cars.find((c) => c.leftSlot === slot.id)
      if (car) {
        if (car.leftSlot && this.tagCar === car) this.showTag(null) // no "goodbye", it stays
        this.driveIntoSlot(car, slot)
      }
      else this.placeParked(slot)
    } else if (status === 'free' && slot.car) {
      const car = slot.car
      slot.car = null
      if (!car.byCard) { // nobody tapped a card for this car: it just disappears
        this.removeCar(car)
        return null
      }
      // the car backs out (or turns round if it had not finished parking) and leaves on the right
      car.speed = 3.5
      car.leftSlot = slot.id
      car.path = [{ x: slot.x, z: ROAD_Z - 0.6 }, { x: slot.x + 1.2, z: ROAD_Z }, { x: EXIT_X + 10, z: ROAD_Z, act: () => this.removeCar(car) }]
      return car // so the page can put a label on it
    }
    return null
  }

  /** Jump straight to the real state: parked cars where spots are occupied, no driving cars (a car finding a spot waits inside). */
  snap(spots) {
    for (const car of [...this.cars]) {
      if (car.pending) {
        car.path = []
        car.g.position.set(INSIDE_X, 0, ROAD_Z)
        car.g.rotation.y = Math.PI / 2
        continue
      }
      const parked = Object.values(this.slots).some((sl) => sl.car === car && !car.path.length)
      if (!parked) {
        for (const sl of Object.values(this.slots)) if (sl.car === car) sl.car = null
        this.removeCar(car)
      }
    }
    for (const [id, st] of Object.entries(spots)) this.setSpot(id, st.status, true)
    this.showTag(null)
  }

  /**
   * result: opened | denied | full | closed
   * opts.code: colour code of the card
   * opts.text / opts.kind: what the label above the car says
   */
  gateEvent(result, opts = {}) {
    if (result === 'closed') return this.setGate(false)
    this.blinkReader()
    // Node-RED may have told us "you are inside" a moment before the gate opened, so my car can already
    // be waiting inside (showWaiting). Replace it: one card = one car.
    if (result === 'opened' && opts.plate) {
      this.cars.filter((c) => c.pending && c.plate === opts.plate).forEach((c) => this.removeCar(c))
    }
    if (opts.instant || this.movingCars() >= 3) {
      // busy or catching up: no animation, only the result
      if (result === 'opened') {
        this.setGate(true)
        // no drive animation, but the car is there: waiting just inside the gate for its spot
        const car = this.makeCar(opts.code, opts.plate)
        car.g.position.set(INSIDE_X, 0, ROAD_Z)
        car.g.rotation.y = Math.PI / 2
        car.pending = true
        car.byCard = true
      }
      return
    }
    if (result === 'opened') {
      this.setGate(true)
      // the card's car comes up the road, passes the reader and the open barrier
      const car = this.makeCar(opts.code, opts.plate)
      car.byCard = true
      car.g.position.set(READER_X - 4, 0, ROAD_Z)
      car.g.rotation.y = Math.PI / 2
      this.showTag(car, opts.text || 'Access granted', opts.kind || 'ok')
      const slot = opts.spot && this.slots[opts.spot]
      if (slot && !slot.car) {
        // the system reserved a spot (website tap): drive straight there, wait for the sensor to confirm
        slot.reservedUntil = performance.now() + 60000
        slot.glow.material.color.set(0x4cc3ff)
        this.driveIntoSlot(car, slot)
        car.path.unshift({ x: INSIDE_X, z: ROAD_Z })
      } else {
        car.pending = true // card at the real reader: wait inside until a sensor reports which spot it took
        car.path = [{ x: INSIDE_X, z: ROAD_Z }]
      }
    } else {
      // denied (unknown card) or full: drive up, get refused, drive away
      const car = this.makeCar(opts.code, opts.plate)
      car.g.position.set(READER_X - 5, 0, ROAD_Z)
      car.g.rotation.y = Math.PI / 2
      car.path = [
        { x: READER_X - 0.5, z: ROAD_Z, act: () => { car.wait = 1.4; this.showTag(car, opts.text || 'Access denied', opts.kind || 'no') } },
        { x: -40, z: ROAD_Z, act: () => this.removeCar(car) },
      ]
    }
  }

  setGate(open) {
    this.gateOpen = open
    const c = open ? 0x37d67a : 0xff5a4d
    this.lampLight.material.color.set(c)
    this.lampLight.material.emissive.set(c)
  }

  blinkReader() {
    this.readerLight.material.emissive.set(0x4cc3ff)
    clearTimeout(this.readerTimer)
    this.readerTimer = setTimeout(() => this.readerLight.material.emissive.set(0x000000), 700)
  }

  showTag(car, text, kind, ms = 2800) {
    this.tagCar = car
    this.tagEl.hidden = !car
    if (!car) return
    this.tagEl.textContent = text
    this.tagEl.className = 'scene-tag ' + (kind || '')
    clearTimeout(this.tagTimer)
    this.tagTimer = setTimeout(() => this.tagCar === car && this.showTag(null), ms)
  }

  // ================= camera controls (drag = rotate, wheel/pinch = zoom) =================
  placeCamera() {
    const { th, ph, r, target } = this.orbit
    this.camera.position.set(target.x + r * Math.sin(ph) * Math.sin(th), r * Math.cos(ph), target.z + r * Math.sin(ph) * Math.cos(th))
    this.camera.lookAt(target)
  }

  bindControls() {
    const el = this.renderer.domElement
    const pointers = new Map()
    let pinch = null
    this.onDown = (e) => { pointers.set(e.pointerId, [e.clientX, e.clientY]); el.setPointerCapture(e.pointerId) }
    this.onUp = (e) => { pointers.delete(e.pointerId); pinch = null }
    this.onMove = (e) => {
      if (!pointers.has(e.pointerId)) return
      const [px, py] = pointers.get(e.pointerId)
      pointers.set(e.pointerId, [e.clientX, e.clientY])
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()]
        const d = Math.hypot(a[0] - b[0], a[1] - b[1])
        if (pinch) this.zoom((pinch - d) * 0.05)
        pinch = d
        return
      }
      this.orbit.th -= (e.clientX - px) * 0.006
      this.orbit.ph = Math.max(0.3, Math.min(1.35, this.orbit.ph - (e.clientY - py) * 0.006))
      this.placeCamera()
    }
    this.onWheel = (e) => { e.preventDefault(); this.zoom(e.deltaY * 0.02) }
    el.addEventListener('pointerdown', this.onDown)
    el.addEventListener('pointermove', this.onMove)
    el.addEventListener('pointerup', this.onUp)
    el.addEventListener('pointercancel', this.onUp)
    el.addEventListener('wheel', this.onWheel, { passive: false })
  }

  zoom(delta) {
    this.orbit.r = Math.max(9, Math.min(40, this.orbit.r + delta))
    this.placeCamera()
  }

  resize() {
    const w = this.container.clientWidth
    const h = this.container.clientHeight
    if (!w || !h) return
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    // the info panel covers part of the screen, so shift the picture into the free area:
    // phone -> panel at the bottom, move the lot up; desktop -> panel on the right, move the lot left
    const phone = w < 700
    this.orbit.r = phone ? 33 : 25
    if (phone) this.camera.setViewOffset(w, h, 0, h * 0.2, w, h)
    else this.camera.setViewOffset(w, h, 170, 0, w, h)
    this.camera.updateProjectionMatrix()
    this.placeCamera()
  }

  // ================= animation loop =================
  frame() {
    this.timer.update()
    const dt = Math.min(this.timer.getDelta(), 0.05)
    // barrier arm swings smoothly to its target angle
    this.arm.rotation.x += ((this.gateOpen ? -Math.PI / 2.2 : 0) - this.arm.rotation.x) * Math.min(1, dt * 4)

    const now = performance.now()
    // a reserved spot the sensor never confirmed: the car leaves again after 60 s
    for (const slot of Object.values(this.slots)) {
      if (slot.reservedUntil && now > slot.reservedUntil) {
        slot.reservedUntil = 0
        const car = slot.car
        slot.car = null
        this.setSpot(slot.id, slot.status)
        if (car) car.path = [{ x: slot.x, z: ROAD_Z - 0.6 }, { x: slot.x + 1.2, z: ROAD_Z }, { x: EXIT_X + 10, z: ROAD_Z, act: () => this.removeCar(car) }]
      }
    }
    for (const car of [...this.cars]) {
      // a car that came in but no sensor reported it within 2 minutes leaves again
      if (car.pending && !car.path.length && now - car.bornAt > FIND_SPOT_MS) {
        car.pending = false
        car.path = [{ x: EXIT_X + 10, z: ROAD_Z, act: () => this.removeCar(car) }]
      }
      if (car.wait > 0) { car.wait -= dt; continue }
      const p = car.path[0]
      if (!p) continue
      const dx = p.x - car.g.position.x
      const dz = p.z - car.g.position.z
      const d = Math.hypot(dx, dz)
      if (d < 0.05) {
        car.path.shift()
        if (p.act) p.act()
        continue
      }
      const step = Math.min(d, car.speed * dt)
      car.g.position.x += (dx / d) * step
      car.g.position.z += (dz / d) * step
      const diff = ((Math.atan2(dx, dz) - car.g.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI
      car.g.rotation.y += diff * Math.min(1, dt * 6)
    }

    if (this.tagCar) {
      const v = this.tagCar.g.position.clone()
      v.y += 1.7
      v.project(this.camera)
      this.tagEl.style.left = (v.x * 0.5 + 0.5) * this.container.clientWidth + 'px'
      this.tagEl.style.top = (-v.y * 0.5 + 0.5) * this.container.clientHeight + 'px'
    }
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.renderer.setAnimationLoop(null)
    this.resizeObserver.disconnect()
    clearTimeout(this.tagTimer)
    clearTimeout(this.readerTimer)
    const el = this.renderer.domElement
    el.removeEventListener('pointerdown', this.onDown)
    el.removeEventListener('pointermove', this.onMove)
    el.removeEventListener('pointerup', this.onUp)
    el.removeEventListener('pointercancel', this.onUp)
    el.removeEventListener('wheel', this.onWheel)
    this.free(this.scene)
    this.renderer.dispose()
    this.renderer.forceContextLoss() // browsers allow only a few 3D pages at once
    el.remove()
    this.tagEl.remove()
  }
}
