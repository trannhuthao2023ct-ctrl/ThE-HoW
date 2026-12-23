# THE HOW — World Foundation 002

This is a **browser-based visual and engineering preview** of THE HOW's world foundation, using an original natural-landform presentation rather than copying another voxel game's visual style. The main project remains the Godot 4 project in `THE-HOW-GODOT`; this browser build does not replace it and is not a Godot HTML export.

## What this slice demonstrates

- A deterministic test world generated from a numeric seed.
- Streamed 16 × 16 × 16 block chunks around the player, in a small bounded play area.
- A standard terrain block edge of 0.5 m.
- Exposed-face voxel meshing: a face is emitted only when the neighboring block is empty.
- Separate terrain material layers for grass surface, soil, sand, and stone.
- 10 × 10 pixel material textures.
- First-person movement, look controls, grounded movement and jumping.
- Mobile movement joystick, right-side look drag, posture-direction control, and hold-to-jump.
- World observation panel for a block seen in front of the camera.

The candidate plains, forest, and desert zones are **test distributions only**. The official biome catalogue and climate model remain design questions.

## Important fidelity boundaries

- 0.5 m block edge and 0.05 m detailed micro-voxel edge are represented as design constants.
- Each standard block corresponds to 10 × 10 × 10 = 1,000 detailed micro-voxels, but local micro-voxel excavation is **not implemented** in this slice.
- Posture control changes camera height and movement capability as a prototype. It does not yet animate the final voxel character body.
- Trees and foliage are placeholder voxel clusters. The confirmed tree cross-section and branch rules are not yet implemented.
- Terrain collision currently follows the procedural height field. Trees are visual features and do not yet have individual collision.
- No digging, inventory, crafting, dynamic material bonds, collapse simulation, water cycle, weather, plant growth, animals, NPCs, settlement life, dungeon, consciousness world, GoW, save system, or multiplayer is implemented.
- No global world-size constant is fixed here. The playable area is only a test region for procedural consistency and chunk streaming.

## Controls

### Desktop
- `W A S D` or arrow keys: move
- Mouse: look (click the view to capture pointer; `Esc` pauses)
- `Space`: jump
- `E`: inspect a material
- `C`: crouch / return to standing
- `V`: sit / return to standing
- `Shift`: run when posture allows

### Touch
- Left control: move
- Drag the right side of the scene: look
- Right directional ring: gradually change posture / turn torso
- Hold the center: jump (disabled in low postures)
- Observe button: inspect the block in view

## Main project and design references

- Main Godot repository: https://github.com/trannhuthao2023ct-ctrl/THE-HOW-GODOT
- Design identity: `docs/design/01_core_identity.md`
- Voxel and material scale: `docs/design/02_world_voxel_materials.md`
- Architecture: `docs/ARCHITECTURE.md`
- Development phases: `docs/ROADMAP.md`

This web build is a separate test client used to inspect the first technical foundation. All gameplay claims should be read against the implemented scope above.
