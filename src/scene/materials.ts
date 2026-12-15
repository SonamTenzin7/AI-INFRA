import * as THREE from 'three'

const std = (color: string, roughness = 0.6, metalness = 0.2, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra })

/** Shared materials — one GPU program/uniform set each, reused across thousands of meshes. */
export const M = {
  slab: std('#c3c8cd', 0.85, 0.05),
  yard: std('#a9adb1', 0.95, 0),
  concrete: std('#b8bcc1', 0.9, 0.05),
  wall: std('#f2f4f6', 0.8, 0, { transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }),
  glass: std('#d6e7f5', 0.05, 0.1, { transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }),
  rackFrame: std('#1c1e22', 0.55, 0.35),
  rackPanel: std('#24272c', 0.62, 0.3),
  rackDoor: std('#0e1013', 0.6, 0.4, { transparent: true, opacity: 0.86, side: THREE.DoubleSide, depthWrite: false }),
  blank: std('#121417', 0.7, 0.4),
  bezel: std('#24282d', 0.45, 0.7),
  chassis: std('#2b2f35', 0.45, 0.6),
  chassisDark: std('#1a1d21', 0.55, 0.5),
  pcb: std('#174a33', 0.55, 0.15),
  pcbDark: std('#123326', 0.6, 0.15),
  substrate: std('#3a3f2c', 0.5, 0.2),
  coldPlate: std('#b9bec5', 0.22, 1),
  copper: std('#c07a45', 0.3, 1),
  chip: std('#2b2f35', 0.35, 0.5),
  dimm: std('#2a3a2f', 0.5, 0.2),
  dimmChip: std('#111', 0.4, 0.3),
  psu: std('#2d3137', 0.45, 0.6),
  fan: std('#15171a', 0.6, 0.2),
  nvme: std('#4b5360', 0.4, 0.6),
  port: std('#0b0c0e', 0.5, 0.3),
  supply: std('#2f7de1', 0.35, 0.3, { emissive: '#0b2a55', emissiveIntensity: 0.6 }),
  ret: std('#e0582f', 0.35, 0.3, { emissive: '#4d1607', emissiveIntensity: 0.6 }),
  fws: std('#2aa198', 0.4, 0.3),
  fwr: std('#c9822b', 0.4, 0.3),
  busway: std('#8d939b', 0.4, 0.7),
  tray: std('#e2b52b', 0.5, 0.2),
  cabinet: std('#c9cdd1', 0.55, 0.25),
  cabinetLight: std('#eceef1', 0.5, 0.15),
  equipmentGreen: std('#4f6b57', 0.6, 0.3),
  steel: std('#a3aab2', 0.35, 0.75),
  ledGreen: new THREE.MeshBasicMaterial({ color: '#3cff8a' }),
  ledBlue: new THREE.MeshBasicMaterial({ color: '#4fb3ff' }),
  ledAmber: new THREE.MeshBasicMaterial({ color: '#ffb347' }),
  screen: new THREE.MeshBasicMaterial({ color: '#0d3b52' }),
  ceilingLight: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
  /** white painted structure: wall bases, columns, ceiling grid */
  paint: std('#f1f3f5', 0.85, 0),
  skirting: std('#8e959c', 0.7, 0.1),
  accentB200: new THREE.MeshBasicMaterial({ color: '#3fb6a8' }),
  accentB300: new THREE.MeshBasicMaterial({ color: '#d9a441' }),
}

/** Disable raycasting on decorative meshes. */
export const noRay = () => null
