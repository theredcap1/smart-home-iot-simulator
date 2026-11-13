// Positions shared by several scene modules (metres).
// House: x -4..6, z -4..4 · Garage: x 6.3..12.3, z -3..4 · Garden: x -17..-4.5
export const LAYOUT = {
  floorY: 0.2,                         // top of the house floor
  sprinkler:      [-10.1, 0.7, 0.5],
  router:         [-2.4, 1.0, -3.6],
  beacon:         [6, 3.2, 4.05],
  // living-room PIR: on the inside of the left wall, just beside the front door
  // (door opening z 0.4..1.4), looking into the room
  roomPir:        [-3.84, 2.5, 1.75],
  roomPirTarget:  [1.6, 0.2, 0.3],
  roomPirLabel:   [-3.3, 3.0, 2.3],
  // LDR light sensor under the ceiling beam (beam bottom at y ≈ 2.91), facing down
  ldr:            [2.6, 2.88, 0],
  ldrLabel:       [2.6, 3.3, 0.4],
  // climate control: radiators (under the window, on the left wall) + AC unit (right wall)
  radiators: [
    { x: 2.8, z: -3.8, rotY: 0 },
    { x: -3.8, z: -2.4, rotY: Math.PI / 2 },
  ],
  ac:             [5.8, 2.55, 0.6],
  // CCTV camera (ESP32-CAM) on a pole in the front yard, filming the front of the house
  cctvPole:       [2, 0, 12.4],
  cctvHead:       [2, 3.6, 12.4],
  cctvTarget:     [-0.5, 0.4, 0.5],
  garagePir:      [11.95, 2.55, 4.2],
  garagePirTarget:[9.3, 0, 8.2],
};
