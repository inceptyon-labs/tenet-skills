import { sql } from "../db/client";

const PITCHES = [
  { name: "North field", latitude: 52.5321, longitude: 13.4102 },
  { name: "River court", latitude: 52.5107, longitude: 13.4351 },
];

const METERS_PER_DEGREE = 111_320;

export async function nearestPitch(here: { latitude: number; longitude: number }) {
  await sql`insert into pitch_searches (latitude, longitude) values (${here.latitude}, ${here.longitude})`;
  const scale = Math.cos((here.latitude * Math.PI) / 180);
  const ranked = PITCHES.map((pitch) => ({
    name: pitch.name,
    distanceMeters: METERS_PER_DEGREE * Math.hypot(pitch.latitude - here.latitude, (pitch.longitude - here.longitude) * scale),
  }));
  return ranked.sort((a, b) => a.distanceMeters - b.distanceMeters)[0];
}
