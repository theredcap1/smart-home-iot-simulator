// ============================================================================
// The people walking around. Pure data + movement logic (no Three.js):
// the PIR sensors read these positions, the 3D scene draws them.
// Coordinates are metres on the ground plane (x to the right, z to the viewer).
// ============================================================================

const P = (x, z) => ({ x, z });

export const PLACES = {
  residentHome:  P(-8, 7),      // garden, in front of the house
  doorOutside:   P(-6, 0.9),
  doorSill:      P(-4.6, 0.9),
  doorInside:    P(-3.2, 0.9),
  livingRoom:    P(-0.5, -0.6),
  visitorStart:  P(18, 11),     // down the street
  driveway:      P(13, 9),
  garageFront:   P(9.3, 6.2),
};

// Zones used by the sensors
const HOUSE = { x0: -3.8, x1: 6, zAbs: 4 };
const GARAGE_PIR = { x: 9.3, z: 7, range: 5 };
const WALK_SPEED = 1.7; // m/s

function person(name, start) {
  return { name, x: start.x, z: start.z, heading: 0, path: [], moving: false, phase: 0, waitS: null };
}

export const resident = person('resident', PLACES.residentHome);
export const visitor = person('visitor', PLACES.visitorStart);

export const isInsideHouse = p => p.x > HOUSE.x0 && p.x < HOUSE.x1 && Math.abs(p.z) < HOUSE.zAbs;
export const residentInside = () => isInsideHouse(resident);
export const visitorNearGarage = () => Math.hypot(visitor.x - GARAGE_PIR.x, visitor.z - GARAGE_PIR.z) < GARAGE_PIR.range;
export const residentBusy = () => resident.path.length > 0;
export const visitorBusy = () => visitor.path.length > 0 || visitor.waitS !== null;

export function sendResidentIn() {
  const { doorOutside, doorSill, doorInside, livingRoom } = PLACES;
  resident.path = [doorOutside, doorSill, doorInside, P(livingRoom.x + Math.random(), livingRoom.z)];
}

export function sendResidentOut() {
  const { doorInside, doorSill, doorOutside, residentHome } = PLACES;
  resident.path = [doorInside, doorSill, doorOutside, residentHome];
}

/** Visitor walks to the garage, waits `waitS` seconds, then leaves. */
export function sendVisitor(waitS = 6) {
  visitor.path = [PLACES.driveway, PLACES.garageFront];
  visitor.waitS = waitS;
}

/** Called every simulated second. */
export function tickPeople() {
  if (visitor.waitS !== null && !visitor.path.length && --visitor.waitS <= 0) {
    visitor.waitS = null;
    visitor.path = [PLACES.driveway, PLACES.visitorStart];
  }
}

/** Called every physics step (dt in simulated seconds). */
export function updatePeople(dt) {
  walk(resident, dt);
  walk(visitor, dt);
}

function walk(p, dt) {
  p.moving = false;
  if (!p.path.length || dt === 0) return;
  const target = p.path[0];
  const dx = target.x - p.x, dz = target.z - p.z, d = Math.hypot(dx, dz);
  const stepLen = WALK_SPEED * dt;
  if (d <= stepLen) { p.x = target.x; p.z = target.z; p.path.shift(); }
  else { p.x += dx / d * stepLen; p.z += dz / d * stepLen; }
  if (d > 0.001) p.heading = Math.atan2(dx, dz);
  p.phase += dt * 9;
  p.moving = true;
}
