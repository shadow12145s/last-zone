/**
 * Fast bounded local A* grid pathfinder for AI bots (Batch D).
 * Operates on a lightweight local window around the bot (zero huge global navmesh RAM cost),
 * probing obstacle clearance with Rapier raycasts only when a bot encounters a wall or doorway.
 */

const DIRS = [
  [1, 0, 1.0],
  [-1, 0, 1.0],
  [0, 1, 1.0],
  [0, -1, 1.0],
  [1, 1, 1.414],
  [-1, 1, 1.414],
  [1, -1, 1.414],
  [-1, -1, 1.414],
];

export class NavGrid {
  /**
   * Computes a detour path of [{ x, z }, ...] around solid obstacles from start to goal.
   * Returns null if direct line is clear, unreachable, or max iterations exceeded.
   */
  static findLocalPath(physicsManager, startPos, goalPos, excludeCollider = undefined, options = {}) {
    if (!physicsManager?.castRay || !startPos || !goalPos) return null;

    const cellSize = options.cellSize ?? 2.0;
    const halfCells = options.halfCells ?? 9; // 19x19 = 361 cells max (~36m x 36m window)
    const maxIters = options.maxIters ?? 180;
    const probeY = (startPos.y || 0) + 1.0;

    // Clamp local goal inside search window
    const dxTotal = goalPos.x - startPos.x;
    const dzTotal = goalPos.z - startPos.z;
    const maxSpan = (halfCells - 1) * cellSize;
    const distTotal = Math.hypot(dxTotal, dzTotal);
    if (distTotal < 2.2) return null;

    const clampScale = distTotal > maxSpan ? maxSpan / distTotal : 1;
    const gx = Math.round((dxTotal * clampScale) / cellSize);
    const gz = Math.round((dzTotal * clampScale) / cellSize);
    const originX = startPos.x;
    const originZ = startPos.z;

    const keyOf = (cx, cz) => (cx + halfCells) * 64 + (cz + halfCells);
    const blockedCache = new Map();

    const isBlocked = (cx, cz, fromCx, fromCz) => {
      if (Math.abs(cx) > halfCells || Math.abs(cz) > halfCells) return true;
      const edgeKey = `${fromCx},${fromCz}->${cx},${cz}`;
      if (blockedCache.has(edgeKey)) return blockedCache.get(edgeKey);
      const ax = originX + fromCx * cellSize;
      const az = originZ + fromCz * cellSize;
      const bx = originX + cx * cellSize;
      const bz = originZ + cz * cellSize;
      const segX = bx - ax;
      const segZ = bz - az;
      const segLen = Math.hypot(segX, segZ);
      const hit = physicsManager.castRay(
        ax,
        probeY,
        az,
        segX / segLen,
        0,
        segZ / segLen,
        segLen + 0.35,
        excludeCollider
      );
      const blocked = Boolean(hit && hit.timeOfImpact <= segLen + 0.2);
      blockedCache.set(edgeKey, blocked);
      return blocked;
    };

    const startKey = keyOf(0, 0);
    const goalKey = keyOf(gx, gz);
    const open = [{ cx: 0, cz: 0, key: startKey, g: 0, f: Math.hypot(gx, gz) }];
    const cameFrom = new Map();
    const gScore = new Map([[startKey, 0]]);
    const closed = new Set();

    let bestNode = open[0];
    let bestH = Math.hypot(gx, gz);
    let iters = 0;

    while (open.length > 0 && iters < maxIters) {
      iters += 1;
      // Pick lowest f-score node
      let bestIdx = 0;
      for (let i = 1; i < open.length; i += 1) {
        if (open[i].f < open[bestIdx].f) bestIdx = i;
      }
      const cur = open.splice(bestIdx, 1)[0];
      if (closed.has(cur.key)) continue;
      closed.add(cur.key);

      const hCur = Math.hypot(gx - cur.cx, gz - cur.cz);
      if (hCur < bestH) {
        bestH = hCur;
        bestNode = cur;
      }

      if (cur.key === goalKey || hCur <= 1.1) {
        bestNode = cur;
        break;
      }

      for (let d = 0; d < DIRS.length; d += 1) {
        const [ox, oz, cost] = DIRS[d];
        const nx = cur.cx + ox;
        const nz = cur.cz + oz;
        if (Math.abs(nx) > halfCells || Math.abs(nz) > halfCells) continue;
        const nKey = keyOf(nx, nz);
        if (closed.has(nKey)) continue;
        if (isBlocked(nx, nz, cur.cx, cur.cz)) continue;

        const tentativeG = cur.g + cost;
        if (tentativeG < (gScore.get(nKey) ?? Infinity)) {
          cameFrom.set(nKey, cur.key);
          gScore.set(nKey, tentativeG);
          const f = tentativeG + Math.hypot(gx - nx, gz - nz);
          open.push({ cx: nx, cz: nz, key: nKey, g: tentativeG, f });
        }
      }
    }

    if (bestNode.key === startKey) return null;

    // Reconstruct path from best reached node back to start
    const path = [];
    let k = bestNode.key;
    while (k !== startKey && cameFrom.has(k)) {
      const cx = Math.floor(k / 64) - halfCells;
      const cz = (k % 64) - halfCells;
      path.push({ x: originX + cx * cellSize, z: originZ + cz * cellSize });
      k = cameFrom.get(k);
    }
    path.reverse();
    return path.length > 0 ? path : null;
  }
}
