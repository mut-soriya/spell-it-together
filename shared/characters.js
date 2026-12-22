'use strict';

(function (root, createRoster) {
  const roster = createRoster();
  if (typeof module === 'object' && module.exports) {
    module.exports = roster;
  } else {
    root.SPELL_CHARACTER_ROSTER = roster;
  }
})(typeof window === 'undefined' ? globalThis : window, () => {
  const types = [
    {
      id: 'slime',
      name: 'Slime',
      variants: [
        { id: 'slime_bubbles', name: 'Bubbles', color: '#38D9A9', mark: '✦' },
        { id: 'slime_gem', name: 'Gem', color: '#A78BFA', mark: '◆' },
        { id: 'slime_berry', name: 'Berry', color: '#FB7185', mark: '♥' },
        { id: 'slime_sunbeam', name: 'Sunbeam', color: '#FACC15', mark: '☼' },
        { id: 'slime_comet', name: 'Comet', color: '#60A5FA', mark: '★' },
      ],
    },
    {
      id: 'cat',
      name: 'Cat',
      variants: [
        { id: 'cat_tiger', name: 'Tiger', color: '#F59E0B', mark: '✦' },
        { id: 'cat_moon', name: 'Moon', color: '#94A3B8', mark: '☾' },
        { id: 'cat_berry', name: 'Berry', color: '#EC4899', mark: '♥' },
        { id: 'cat_mint', name: 'Mint', color: '#34D399', mark: '◆' },
        { id: 'cat_galaxy', name: 'Galaxy', color: '#A78BFA', mark: '★' },
      ],
    },
    {
      id: 'robot',
      name: 'Robot',
      variants: [
        { id: 'robot_bolt', name: 'Bolt', color: '#60A5FA', mark: '⚡' },
        { id: 'robot_pixel', name: 'Pixel', color: '#FACC15', mark: '▦' },
        { id: 'robot_copper', name: 'Copper', color: '#F97316', mark: '◆' },
        { id: 'robot_neon', name: 'Neon', color: '#22D3EE', mark: '✦' },
        { id: 'robot_astro', name: 'Astro', color: '#E2E8F0', mark: '★' },
      ],
    },
    {
      id: 'ghost',
      name: 'Ghost',
      variants: [
        { id: 'ghost_boo', name: 'Boo', color: '#C4B5FD', mark: '✦' },
        { id: 'ghost_wisp', name: 'Wisp', color: '#67E8F9', mark: '☼' },
        { id: 'ghost_peach', name: 'Peach', color: '#FDA4AF', mark: '♥' },
        { id: 'ghost_mellow', name: 'Mellow', color: '#FEF08A', mark: '★' },
        { id: 'ghost_moss', name: 'Moss', color: '#A7F3D0', mark: '◆' },
      ],
    },
    {
      id: 'alien',
      name: 'Alien',
      variants: [
        { id: 'alien_zorp', name: 'Zorp', color: '#A3E635', mark: '✦' },
        { id: 'alien_nova', name: 'Nova', color: '#F472B6', mark: '★' },
        { id: 'alien_orbit', name: 'Orbit', color: '#38BDF8', mark: '☾' },
        { id: 'alien_sprout', name: 'Sprout', color: '#4ADE80', mark: '◆' },
        { id: 'alien_comet', name: 'Comet', color: '#C084FC', mark: '☄' },
      ],
    },
    {
      id: 'dino',
      name: 'Dino',
      variants: [
        { id: 'dino_rex', name: 'Rex', color: '#22C55E', mark: '★' },
        { id: 'dino_fern', name: 'Fern', color: '#84CC16', mark: '❋' },
        { id: 'dino_pebble', name: 'Pebble', color: '#60A5FA', mark: '◆' },
        { id: 'dino_spike', name: 'Spike', color: '#F97316', mark: '✦' },
        { id: 'dino_fossil', name: 'Fossil', color: '#D6B98C', mark: '☼' },
      ],
    },
    {
      id: 'bunny',
      name: 'Bunny',
      variants: [
        { id: 'bunny_clover', name: 'Clover', color: '#4ADE80', mark: '❋' },
        { id: 'bunny_mochi', name: 'Mochi', color: '#FBCFE8', mark: '♥' },
        { id: 'bunny_poppy', name: 'Poppy', color: '#FB7185', mark: '✦' },
        { id: 'bunny_skipper', name: 'Skipper', color: '#60A5FA', mark: '★' },
        { id: 'bunny_moonbeam', name: 'Moonbeam', color: '#C4B5FD', mark: '☾' },
      ],
    },
    {
      id: 'monster',
      name: 'Monster',
      variants: [
        { id: 'monster_chomp', name: 'Chomp', color: '#F97316', mark: '✦' },
        { id: 'monster_fuzz', name: 'Fuzz', color: '#F472B6', mark: '♥' },
        { id: 'monster_gloop', name: 'Gloop', color: '#A3E635', mark: '◆' },
        { id: 'monster_snaggle', name: 'Snaggle', color: '#60A5FA', mark: '★' },
        { id: 'monster_rumble', name: 'Rumble', color: '#A78BFA', mark: '☼' },
      ],
    },
  ];
  const variants = Object.create(null);
  for (const type of types) {
    for (const variant of type.variants) {
      variants[variant.id] = { ...variant, typeId: type.id, typeName: type.name };
    }
  }
  return { types, variants, characters: Object.keys(variants) };
});
