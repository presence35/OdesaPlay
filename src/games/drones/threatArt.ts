// One place that knows what each threat's art file is called. The MiG is a
// real cut-out PNG now, everything else is the photographic webp set.
export const threatFile = (family: string) =>
  family === 'aviation' ? 'threat_aviation.png' : `threat_${family}.webp`;

export const threatUrl = (pack: string, family: string) =>
  `/games/drones/threats/${pack}/${threatFile(family)}`;
