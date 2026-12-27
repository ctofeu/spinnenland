import { CRAFTING_RECIPES } from '@shared/constants';
import type { BlockRotation, ItemType, RecipeId } from '@shared/types';

export interface HouseBlockSpec {
  dx: number;
  dy: number;
  dz: number;
  item: ItemType;
  rotation?: BlockRotation;
  paintable?: boolean;
}

export interface HouseBlueprint {
  id: string;
  radius: number;
  blocks: HouseBlockSpec[];
  admireOffset: { dx: number; dz: number };
}

/**
 * Architectural catalog of 4 distinct, 2+ blocks tall, roofed wooden house designs
 * for Spinnenland's Demo Mode. Blocks are strictly ordered bottom-to-top (dy = 0..3)
 * and leave (door.dx, 1, door.dz) empty because wood_door automatically spans 2 blocks.
 */
export const HOUSE_CATALOG: readonly HouseBlueprint[] = [
  // 1. Giebel-Häuschen (4×4, 2-block walls + pitched stair gable roof & wood ridge)
  {
    id: 'gable_cottage',
    radius: 2,
    admireOffset: { dx: 0.5, dz: 6.2 },
    blocks: [
      // Ground floor (dy = 0)
      { dx: -1, dy: 0, dz: -1, item: 'wood_wall', paintable: true },
      { dx: 0, dy: 0, dz: -1, item: 'wood_window', rotation: 0 },
      { dx: 1, dy: 0, dz: -1, item: 'wood_window', rotation: 0 },
      { dx: 2, dy: 0, dz: -1, item: 'wood_wall', paintable: true },
      { dx: -1, dy: 0, dz: 0, item: 'wood_window', rotation: 1 },
      { dx: -1, dy: 0, dz: 1, item: 'wood_wall', paintable: true },
      { dx: 2, dy: 0, dz: 0, item: 'wood_window', rotation: 1 },
      { dx: 2, dy: 0, dz: 1, item: 'wood_wall', paintable: true },
      { dx: -1, dy: 0, dz: 2, item: 'wood_wall', paintable: true },
      { dx: 0, dy: 0, dz: 2, item: 'wood_door', rotation: 0, paintable: true },
      { dx: 1, dy: 0, dz: 2, item: 'wood_window', rotation: 0 },
      { dx: 2, dy: 0, dz: 2, item: 'wood_wall', paintable: true },

      // Second story (dy = 1; (0,1,2) stays open for upper half of wood_door!)
      { dx: -1, dy: 1, dz: -1, item: 'wood_wall', paintable: true },
      { dx: 0, dy: 1, dz: -1, item: 'wood_window', rotation: 0 },
      { dx: 1, dy: 1, dz: -1, item: 'wood_window', rotation: 0 },
      { dx: 2, dy: 1, dz: -1, item: 'wood_wall', paintable: true },
      { dx: -1, dy: 1, dz: 0, item: 'wood_window', rotation: 1 },
      { dx: -1, dy: 1, dz: 1, item: 'wood_wall', paintable: true },
      { dx: 2, dy: 1, dz: 0, item: 'wood_window', rotation: 1 },
      { dx: 2, dy: 1, dz: 1, item: 'wood_wall', paintable: true },
      { dx: -1, dy: 1, dz: 2, item: 'wood_wall', paintable: true },
      { dx: 1, dy: 1, dz: 2, item: 'wood_window', rotation: 0 },
      { dx: 2, dy: 1, dz: 2, item: 'wood_wall', paintable: true },

      // Pitched gable roof slopes (dy = 2)
      { dx: -1, dy: 2, dz: -1, item: 'wood_stairs', rotation: 1 },
      { dx: -1, dy: 2, dz: 0, item: 'wood_stairs', rotation: 1 },
      { dx: -1, dy: 2, dz: 1, item: 'wood_stairs', rotation: 1 },
      { dx: -1, dy: 2, dz: 2, item: 'wood_stairs', rotation: 1 },
      { dx: 2, dy: 2, dz: -1, item: 'wood_stairs', rotation: 3 },
      { dx: 2, dy: 2, dz: 0, item: 'wood_stairs', rotation: 3 },
      { dx: 2, dy: 2, dz: 1, item: 'wood_stairs', rotation: 3 },
      { dx: 2, dy: 2, dz: 2, item: 'wood_stairs', rotation: 3 },
      // Gable peaks & eaves (dy = 2)
      { dx: 0, dy: 2, dz: -1, item: 'wood', paintable: true },
      { dx: 1, dy: 2, dz: -1, item: 'wood', paintable: true },
      { dx: 0, dy: 2, dz: 0, item: 'wood' },
      { dx: 1, dy: 2, dz: 0, item: 'wood' },
      { dx: 0, dy: 2, dz: 1, item: 'wood' },
      { dx: 1, dy: 2, dz: 1, item: 'wood' },
      { dx: 0, dy: 2, dz: 2, item: 'wood', paintable: true },
      { dx: 1, dy: 2, dz: 2, item: 'wood', paintable: true },

      // Ridge beam (dy = 3)
      { dx: 0, dy: 3, dz: -1, item: 'wood', paintable: true },
      { dx: 1, dy: 3, dz: -1, item: 'wood', paintable: true },
      { dx: 0, dy: 3, dz: 0, item: 'wood' },
      { dx: 1, dy: 3, dz: 0, item: 'wood' },
      { dx: 0, dy: 3, dz: 1, item: 'wood' },
      { dx: 1, dy: 3, dz: 1, item: 'wood' },
      { dx: 0, dy: 3, dz: 2, item: 'wood', paintable: true },
      { dx: 1, dy: 3, dz: 2, item: 'wood', paintable: true },
    ],
  },

  // 2. Veranda-Chalet (5×4 with covered front porch columns & sloping roof)
  {
    id: 'porch_chalet',
    radius: 3,
    admireOffset: { dx: 0, dz: 6.5 },
    blocks: [
      // Ground floor cabin (x ∈ [-2, 2], z ∈ [-1, 1]) + porch columns at z = 2
      { dx: -2, dy: 0, dz: -1, item: 'wood_wall', paintable: true },
      { dx: -1, dy: 0, dz: -1, item: 'wood_window', rotation: 0 },
      { dx: 0, dy: 0, dz: -1, item: 'wood_window', rotation: 0 },
      { dx: 1, dy: 0, dz: -1, item: 'wood_window', rotation: 0 },
      { dx: 2, dy: 0, dz: -1, item: 'wood_wall', paintable: true },
      { dx: -2, dy: 0, dz: 0, item: 'wood_window', rotation: 1 },
      { dx: 2, dy: 0, dz: 0, item: 'wood_window', rotation: 1 },
      { dx: -2, dy: 0, dz: 1, item: 'wood_wall', paintable: true },
      { dx: -1, dy: 0, dz: 1, item: 'wood_window', rotation: 0 },
      { dx: 0, dy: 0, dz: 1, item: 'wood_door', rotation: 0, paintable: true },
      { dx: 1, dy: 0, dz: 1, item: 'wood_window', rotation: 0 },
      { dx: 2, dy: 0, dz: 1, item: 'wood_wall', paintable: true },
      { dx: -2, dy: 0, dz: 2, item: 'wood_wall', paintable: true },
      { dx: 2, dy: 0, dz: 2, item: 'wood_wall', paintable: true },

      // Second story (dy = 1; (0,1,1) stays open for upper door half)
      { dx: -2, dy: 1, dz: -1, item: 'wood_wall', paintable: true },
      { dx: -1, dy: 1, dz: -1, item: 'wood_window', rotation: 0 },
      { dx: 0, dy: 1, dz: -1, item: 'wood_wall', paintable: true },
      { dx: 1, dy: 1, dz: -1, item: 'wood_window', rotation: 0 },
      { dx: 2, dy: 1, dz: -1, item: 'wood_wall', paintable: true },
      { dx: -2, dy: 1, dz: 0, item: 'wood_window', rotation: 1 },
      { dx: 2, dy: 1, dz: 0, item: 'wood_window', rotation: 1 },
      { dx: -2, dy: 1, dz: 1, item: 'wood_wall', paintable: true },
      { dx: -1, dy: 1, dz: 1, item: 'wood_window', rotation: 0 },
      { dx: 1, dy: 1, dz: 1, item: 'wood_window', rotation: 0 },
      { dx: 2, dy: 1, dz: 1, item: 'wood_wall', paintable: true },
      { dx: -2, dy: 1, dz: 2, item: 'wood_wall', paintable: true },
      { dx: 2, dy: 1, dz: 2, item: 'wood_wall', paintable: true },

      // Sloping chalet roof over cabin + front porch (dy = 2)
      { dx: -2, dy: 2, dz: -1, item: 'wood_stairs', rotation: 0 },
      { dx: -1, dy: 2, dz: -1, item: 'wood_stairs', rotation: 0 },
      { dx: 0, dy: 2, dz: -1, item: 'wood_stairs', rotation: 0 },
      { dx: 1, dy: 2, dz: -1, item: 'wood_stairs', rotation: 0 },
      { dx: 2, dy: 2, dz: -1, item: 'wood_stairs', rotation: 0 },
      { dx: -2, dy: 2, dz: 0, item: 'wood' },
      { dx: -1, dy: 2, dz: 0, item: 'wood' },
      { dx: 0, dy: 2, dz: 0, item: 'wood' },
      { dx: 1, dy: 2, dz: 0, item: 'wood' },
      { dx: 2, dy: 2, dz: 0, item: 'wood' },
      { dx: -2, dy: 2, dz: 1, item: 'wood' },
      { dx: -1, dy: 2, dz: 1, item: 'wood' },
      { dx: 0, dy: 2, dz: 1, item: 'wood' },
      { dx: 1, dy: 2, dz: 1, item: 'wood' },
      { dx: 2, dy: 2, dz: 1, item: 'wood' },
      { dx: -2, dy: 2, dz: 2, item: 'wood_stairs', rotation: 2 },
      { dx: -1, dy: 2, dz: 2, item: 'wood_stairs', rotation: 2 },
      { dx: 0, dy: 2, dz: 2, item: 'wood_stairs', rotation: 2 },
      { dx: 1, dy: 2, dz: 2, item: 'wood_stairs', rotation: 2 },
      { dx: 2, dy: 2, dz: 2, item: 'wood_stairs', rotation: 2 },

      // Roof ridge (dy = 3)
      { dx: -2, dy: 3, dz: 0, item: 'wood', paintable: true },
      { dx: -1, dy: 3, dz: 0, item: 'wood', paintable: true },
      { dx: 0, dy: 3, dz: 0, item: 'wood', paintable: true },
      { dx: 1, dy: 3, dz: 0, item: 'wood', paintable: true },
      { dx: 2, dy: 3, dz: 0, item: 'wood', paintable: true },
    ],
  },

  // 3. Aussichts-Pavillon (3×3 two-story lookout tower with exterior ladder & rooftop deck)
  {
    id: 'lookout_pavilion',
    radius: 2,
    admireOffset: { dx: 1.5, dz: 5.5 },
    blocks: [
      // Ground floor (dy = 0)
      { dx: -1, dy: 0, dz: -1, item: 'wood_wall', paintable: true },
      { dx: 0, dy: 0, dz: -1, item: 'wood_window', rotation: 0 },
      { dx: 1, dy: 0, dz: -1, item: 'wood_wall', paintable: true },
      { dx: -1, dy: 0, dz: 0, item: 'wood_window', rotation: 1 },
      { dx: 1, dy: 0, dz: 0, item: 'wood_window', rotation: 1 },
      { dx: -1, dy: 0, dz: 1, item: 'wood_wall', paintable: true },
      { dx: 0, dy: 0, dz: 1, item: 'wood_door', rotation: 0, paintable: true },
      { dx: 1, dy: 0, dz: 1, item: 'wood_wall', paintable: true },
      { dx: 2, dy: 0, dz: 0, item: 'ladder', rotation: 3 },

      // Second story (dy = 1; (0,1,1) stays open for upper door half)
      { dx: -1, dy: 1, dz: -1, item: 'wood_wall', paintable: true },
      { dx: 0, dy: 1, dz: -1, item: 'wood_window', rotation: 0 },
      { dx: 1, dy: 1, dz: -1, item: 'wood_wall', paintable: true },
      { dx: -1, dy: 1, dz: 0, item: 'wood_window', rotation: 1 },
      { dx: 1, dy: 1, dz: 0, item: 'wood_window', rotation: 1 },
      { dx: -1, dy: 1, dz: 1, item: 'wood_wall', paintable: true },
      { dx: 1, dy: 1, dz: 1, item: 'wood_wall', paintable: true },
      { dx: 2, dy: 1, dz: 0, item: 'ladder', rotation: 3 },

      // Solid rooftop deck (dy = 2)
      { dx: -1, dy: 2, dz: -1, item: 'wood', paintable: true },
      { dx: 0, dy: 2, dz: -1, item: 'wood' },
      { dx: 1, dy: 2, dz: -1, item: 'wood', paintable: true },
      { dx: -1, dy: 2, dz: 0, item: 'wood' },
      { dx: 0, dy: 2, dz: 0, item: 'wood' },
      { dx: 1, dy: 2, dz: 0, item: 'wood' },
      { dx: -1, dy: 2, dz: 1, item: 'wood', paintable: true },
      { dx: 0, dy: 2, dz: 1, item: 'wood' },
      { dx: 1, dy: 2, dz: 1, item: 'wood', paintable: true },
      { dx: 2, dy: 2, dz: 0, item: 'ladder', rotation: 3 },

      // Corner railings & sloped crown canopy (dy = 3)
      { dx: -1, dy: 3, dz: -1, item: 'wood_wall', paintable: true },
      { dx: 1, dy: 3, dz: -1, item: 'wood_wall', paintable: true },
      { dx: -1, dy: 3, dz: 1, item: 'wood_wall', paintable: true },
      { dx: 1, dy: 3, dz: 1, item: 'wood_wall', paintable: true },
      { dx: 0, dy: 3, dz: -1, item: 'wood_stairs', rotation: 0 },
      { dx: -1, dy: 3, dz: 0, item: 'wood_stairs', rotation: 1 },
      { dx: 0, dy: 3, dz: 1, item: 'wood_stairs', rotation: 2 },
      { dx: 1, dy: 3, dz: 0, item: 'wood_stairs', rotation: 3 },
      { dx: 0, dy: 3, dz: 0, item: 'wood', paintable: true },
    ],
  },

  // 4. Doppeltür-Atelier (5×4 with wide synchronized double swinging doors & hipped stair roof)
  {
    id: 'double_door_studio',
    radius: 3,
    admireOffset: { dx: 0.5, dz: 6.5 },
    blocks: [
      // Ground floor (dy = 0; paired doors at (0,0,2) and (1,0,2) auto-merge into Flügeltür!)
      { dx: -2, dy: 0, dz: -1, item: 'wood_wall', paintable: true },
      { dx: -1, dy: 0, dz: -1, item: 'wood_window', rotation: 0 },
      { dx: 0, dy: 0, dz: -1, item: 'wood_window', rotation: 0 },
      { dx: 1, dy: 0, dz: -1, item: 'wood_window', rotation: 0 },
      { dx: 2, dy: 0, dz: -1, item: 'wood_wall', paintable: true },
      { dx: -2, dy: 0, dz: 0, item: 'wood_window', rotation: 1 },
      { dx: -2, dy: 0, dz: 1, item: 'wood_window', rotation: 1 },
      { dx: 2, dy: 0, dz: 0, item: 'wood_window', rotation: 1 },
      { dx: 2, dy: 0, dz: 1, item: 'wood_window', rotation: 1 },
      { dx: -2, dy: 0, dz: 2, item: 'wood_wall', paintable: true },
      { dx: -1, dy: 0, dz: 2, item: 'wood_window', rotation: 0 },
      { dx: 0, dy: 0, dz: 2, item: 'wood_door', rotation: 0, paintable: true },
      { dx: 1, dy: 0, dz: 2, item: 'wood_door', rotation: 0, paintable: true },
      { dx: 2, dy: 0, dz: 2, item: 'wood_wall', paintable: true },

      // Second story (dy = 1; BOTH (0,1,2) & (1,1,2) stay open for upper double door halves!)
      { dx: -2, dy: 1, dz: -1, item: 'wood_wall', paintable: true },
      { dx: -1, dy: 1, dz: -1, item: 'wood_window', rotation: 0 },
      { dx: 0, dy: 1, dz: -1, item: 'wood_window', rotation: 0 },
      { dx: 1, dy: 1, dz: -1, item: 'wood_window', rotation: 0 },
      { dx: 2, dy: 1, dz: -1, item: 'wood_wall', paintable: true },
      { dx: -2, dy: 1, dz: 0, item: 'wood_window', rotation: 1 },
      { dx: -2, dy: 1, dz: 1, item: 'wood_window', rotation: 1 },
      { dx: 2, dy: 1, dz: 0, item: 'wood_window', rotation: 1 },
      { dx: 2, dy: 1, dz: 1, item: 'wood_window', rotation: 1 },
      { dx: -2, dy: 1, dz: 2, item: 'wood_wall', paintable: true },
      { dx: -1, dy: 1, dz: 2, item: 'wood_window', rotation: 0 },
      { dx: 2, dy: 1, dz: 2, item: 'wood_wall', paintable: true },

      // 4-sided hipped stair roof perimeter + inner flat ceiling (dy = 2)
      { dx: -2, dy: 2, dz: -1, item: 'wood_stairs', rotation: 0 },
      { dx: -1, dy: 2, dz: -1, item: 'wood_stairs', rotation: 0 },
      { dx: 0, dy: 2, dz: -1, item: 'wood_stairs', rotation: 0 },
      { dx: 1, dy: 2, dz: -1, item: 'wood_stairs', rotation: 0 },
      { dx: 2, dy: 2, dz: -1, item: 'wood_stairs', rotation: 0 },
      { dx: -2, dy: 2, dz: 0, item: 'wood_stairs', rotation: 1 },
      { dx: -2, dy: 2, dz: 1, item: 'wood_stairs', rotation: 1 },
      { dx: 2, dy: 2, dz: 0, item: 'wood_stairs', rotation: 3 },
      { dx: 2, dy: 2, dz: 1, item: 'wood_stairs', rotation: 3 },
      { dx: -2, dy: 2, dz: 2, item: 'wood_stairs', rotation: 2 },
      { dx: -1, dy: 2, dz: 2, item: 'wood_stairs', rotation: 2 },
      { dx: 0, dy: 2, dz: 2, item: 'wood_stairs', rotation: 2 },
      { dx: 1, dy: 2, dz: 2, item: 'wood_stairs', rotation: 2 },
      { dx: 2, dy: 2, dz: 2, item: 'wood_stairs', rotation: 2 },
      { dx: -1, dy: 2, dz: 0, item: 'wood' },
      { dx: 0, dy: 2, dz: 0, item: 'wood' },
      { dx: 1, dy: 2, dz: 0, item: 'wood' },
      { dx: -1, dy: 2, dz: 1, item: 'wood' },
      { dx: 0, dy: 2, dz: 1, item: 'wood' },
      { dx: 1, dy: 2, dz: 1, item: 'wood' },

      // Top ridge cap (dy = 3)
      { dx: -1, dy: 3, dz: 0, item: 'wood', paintable: true },
      { dx: 0, dy: 3, dz: 0, item: 'wood', paintable: true },
      { dx: 1, dy: 3, dz: 0, item: 'wood', paintable: true },
      { dx: -1, dy: 3, dz: 1, item: 'wood', paintable: true },
      { dx: 0, dy: 3, dz: 1, item: 'wood', paintable: true },
      { dx: 1, dy: 3, dz: 1, item: 'wood', paintable: true },
    ],
  },
];

export interface BlueprintWoodNeed {
  rawWoodKeep: number;
  itemCounts: Partial<Record<ItemType, number>>;
  craftCounts: Partial<Record<RecipeId, number>>;
  /** Exact total raw `wood` inventory required BEFORE starting craft_parts. */
  targetWoodInventory: number;
}

const ITEM_TO_RECIPE: Partial<Record<ItemType, RecipeId>> = {
  wood_wall: 'wood_wall',
  wood_window: 'wood_window',
  wood_door: 'wood_door',
  wood_stairs: 'wood_stairs',
  ladder: 'ladder',
};

/** Orders blueprint blocks strictly bottom-to-top (dy ascending) and clockwise within each layer. */
export function orderBlueprintBottomUp(blocks: readonly HouseBlockSpec[]): HouseBlockSpec[] {
  return [...blocks].sort((a, b) => {
    if (a.dy !== b.dy) return a.dy - b.dy;
    return Math.atan2(a.dz, a.dx) - Math.atan2(b.dz, b.dx);
  });
}

/** Returns true ONLY when the inventory holds every block item required by the full blueprint. */
export function hasAllBlueprintMaterials(
  bp: HouseBlueprint,
  inv: Partial<Record<ItemType, number>>
): boolean {
  const counts: Partial<Record<ItemType, number>> = {};
  for (const spec of bp.blocks) {
    counts[spec.item] = (counts[spec.item] ?? 0) + 1;
  }
  return (Object.entries(counts) as [ItemType, number][]).every(
    ([item, needed]) => (inv[item] ?? 0) >= needed
  );
}

export function computeBlueprintWoodNeed(
  bp: HouseBlueprint,
  existingInv: Partial<Record<ItemType, number>> = {}
): BlueprintWoodNeed {
  const itemCounts: Partial<Record<ItemType, number>> = {};
  for (const spec of bp.blocks) {
    itemCounts[spec.item] = (itemCounts[spec.item] ?? 0) + 1;
  }

  const rawWoodKeep = itemCounts.wood ?? 0;
  const craftCounts: Partial<Record<RecipeId, number>> = {};
  let craftWoodNeeded = 0;

  for (const [item, needed] of Object.entries(itemCounts) as [ItemType, number][]) {
    const recipeId = ITEM_TO_RECIPE[item];
    if (!recipeId) continue;
    const missing = Math.max(0, needed - (existingInv[item] ?? 0));
    if (missing <= 0) continue;
    const def = CRAFTING_RECIPES[recipeId];
    const times = Math.ceil(missing / def.output.count);
    craftCounts[recipeId] = times;
    craftWoodNeeded += times * (def.inputs.wood ?? 0);
  }

  return {
    rawWoodKeep,
    itemCounts,
    craftCounts,
    targetWoodInventory: rawWoodKeep + craftWoodNeeded,
  };
}
