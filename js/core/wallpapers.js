// Astra — built-in wallpapers, drawn with gradients so they load instantly

export const WALLPAPERS = [
  { id: 'aurora', name: 'Aurora', css:
    'radial-gradient(60% 50% at 22% 30%, rgba(25,179,166,0.75), transparent 70%),' +
    'radial-gradient(55% 45% at 78% 24%, rgba(104,92,230,0.75), transparent 70%),' +
    'radial-gradient(70% 50% at 60% 95%, rgba(244,194,103,0.30), transparent 70%),' +
    'linear-gradient(170deg, #0d1226 0%, #1a2046 55%, #262552 100%)' },
  { id: 'dawn', name: 'Dawn', css:
    'radial-gradient(70% 60% at 80% 10%, rgba(255,214,170,0.95), transparent 70%),' +
    'radial-gradient(60% 60% at 10% 90%, rgba(176,160,255,0.85), transparent 70%),' +
    'linear-gradient(160deg, #ffd9c2 0%, #e9c7f0 45%, #a9b4f5 100%)' },
  { id: 'glacier', name: 'Glacier', css:
    'radial-gradient(60% 50% at 75% 20%, rgba(255,255,255,0.85), transparent 70%),' +
    'radial-gradient(70% 60% at 20% 85%, rgba(64,156,214,0.75), transparent 70%),' +
    'linear-gradient(175deg, #dff1fb 0%, #9fd0ea 50%, #4a8fc4 100%)' },
  { id: 'dune', name: 'Dune', css:
    'radial-gradient(80% 50% at 50% 0%, rgba(255,233,196,0.9), transparent 70%),' +
    'radial-gradient(90% 60% at 30% 110%, rgba(120,58,40,0.85), transparent 70%),' +
    'linear-gradient(180deg, #f6c98f 0%, #e19a62 55%, #9c5238 100%)' },
  { id: 'nebula', name: 'Nebula', css:
    'radial-gradient(45% 40% at 30% 35%, rgba(232,69,107,0.6), transparent 70%),' +
    'radial-gradient(50% 45% at 70% 65%, rgba(80,92,240,0.65), transparent 70%),' +
    'radial-gradient(30% 30% at 55% 25%, rgba(255,255,255,0.12), transparent 70%),' +
    'linear-gradient(160deg, #0a0b18 0%, #1b1538 60%, #2a1240 100%)' },
  { id: 'meadow', name: 'Meadow', css:
    'radial-gradient(70% 55% at 80% 15%, rgba(250,245,200,0.9), transparent 70%),' +
    'radial-gradient(80% 60% at 15% 100%, rgba(25,120,90,0.85), transparent 70%),' +
    'linear-gradient(170deg, #d9f2c8 0%, #8fd0a4 50%, #2f8f78 100%)' },
  { id: 'graphite', name: 'Graphite', css:
    'radial-gradient(60% 50% at 50% 0%, rgba(120,130,160,0.35), transparent 70%),' +
    'linear-gradient(180deg, #2a2f3d 0%, #171a24 100%)' },
];

export function wallpaperCss(prefs, customUrl) {
  if (prefs.wallpaper === 'custom' && customUrl) return `url("${customUrl}") center / cover no-repeat, #141826`;
  const w = WALLPAPERS.find((x) => x.id === prefs.wallpaper) || WALLPAPERS[0];
  return w.css;
}
