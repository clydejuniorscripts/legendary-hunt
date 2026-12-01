# Legendary Hunt - project files

Made by **Clyde Junior** (@clydejuniorscripts). Play it free: https://clydejuniorscripts.itch.io/legendary-hunt

Follow me on X: [@clydejuniordev](https://x.com/clydejuniordev)

Four trainers. One Legendary. You're the Catcher with Pikachu, alongside three AI teammates: a Houndoom tracker, a Snorlax tank and a Gengar that hits it with status moves. Track it, wear it down to 25%, then catch it before it escapes. Hunts: Lugia in a misty forest, Suicune at the Lake of Rage and Ho-Oh at the Burned Tower.

## Watch the trailer

[![Legendary Hunt trailer (click to watch on YouTube)](docs/media/trailer.jpg)](https://www.youtube.com/watch?v=ZT4s4ECwyEo)

*Click the picture to watch the trailer on YouTube.*

## Screenshots

<p>
<img src="docs/media/lugia.jpg" width="49%" alt="Lugia firing Aeroblast in the misty forest">
<img src="docs/media/suicune.jpg" width="49%" alt="Suicune running across the Lake of Rage">
<img src="docs/media/hooh.jpg" width="49%" alt="Ho-Oh setting the Burned Tower on fire">
<img src="docs/media/results.jpg" width="49%" alt="Ho-Oh caught: the results screen">
</p>

These are the full project files so you can run it, pull it apart and make your own version. Free to learn from and build on for non-commercial fan projects. Please credit Clyde Junior (see LICENSE.txt).

## Run it

You need Node.js 22 or newer: https://nodejs.org

```
npm install
npm run dev
```

Open the link it prints (usually http://localhost:5173).

Other commands:
- `npm run build` - builds the finished game into `dist/`. Zip what's inside `dist/` and upload it to itch.io as an HTML game.
- `npm run check` - a bot plays every Legendary on several seeds and prints wins, losses and hunt times. Run it after you change any numbers.

## Controls

- WASD / Arrows: move; mouse: aim
- 1 / Left click: Thunderbolt (hold to keep firing)
- 2 / Space: Quick Attack (dash through attacks)
- 3 / Q: Thunder Wave (paralyzes and slows the Legendary)
- 4 / Right click / E: throw a Poke Ball (works at 25% HP or less)
- Stand next to a fainted partner to revive it
- Esc / P: pause

## What's where

- `game/index.html`, `game/main.ts` - the game loop, screens and input
- `game/sim/legends.ts` - every Legendary's stats, attacks (telegraph shapes, damage, cooldowns) and map. Most of the numbers you'll want to tweak live here.
- `game/sim/lugia-ai.ts`, `suicune-ai.ts`, `hooh-ai.ts` - each Legendary's behaviour
- `game/sim/allies.ts` - the AI teammates (tracker, tank, status)
- `game/sim/world.ts`, `map.ts`, `geom.ts`, `types.ts` - the hunt itself, maps and hit checks
- `game/render/` - drawing: the maps and tiles, effects, the HUD
- `game/tools/` - the balance bot and the tile cutter
- `game/assets/` - the HGSS tile atlas
- `shared/pmd.ts` - loads and animates the PMD Pokemon sprites
- `public/sprites/`, `public/overworlds/` - the Pokemon and trainer sprites the game uses (credits in `CREDITS.md` and `public/sprites/CREDITS.txt`)

## Ideas to make it yours

- Add a new Legendary: add it to `game/sim/legends.ts`, write its AI like `lugia-ai.ts`, give it a map, and add its sprite to `public/sprites` (from PMD Sprite Collab: https://sprites.pmdcollab.org).
- Change the team: swap the teammates in `game/sim/allies.ts`.
- Make it harder or easier: change attack damage, cooldowns and telegraph times in `legends.ts`, then run `npm run check`.

## Credits

Everything the game uses from fan artists is listed in `CREDITS.md`. Keep those credits if you share anything you make.

Pokemon is (c) Nintendo / Creatures / Game Freak / The Pokemon Company. This is an unofficial, non-commercial fan project.

More from Clyde Junior: https://clydejuniorscripts.itch.io · Discord: https://discord.gg/B3UUkz6PFE
