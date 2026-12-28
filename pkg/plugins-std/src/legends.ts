import type {
  LegendsHistoryItem,
  LegendsQueryFilter,
  LegendsReport,
  LegendsRumorItem,
  LegendsVipItem,
  ReadonlyCivView,
} from "@adit/protocol";

export function queryLiveLegends(
  civView: ReadonlyCivView,
  filter?: LegendsQueryFilter,
): LegendsReport {
  const limit = Math.max(1, filter?.limit ?? 50);
  const vips = civView.listVips();
  const vipById = new Map<number, (typeof vips)[number]>();
  for (const v of vips) vipById.set(v.id, v);

  const allHistory = civView.listHistory();
  const filteredHistory: LegendsHistoryItem[] = [];
  for (let i = allHistory.length - 1; i >= 0; i--) {
    const h = allHistory[i];
    if (h === undefined) continue;
    if (filter?.category !== undefined && h.category !== filter.category) continue;
    if (filter?.nodeId !== undefined && h.nodeId !== filter.nodeId) continue;
    if (filter?.vipId !== undefined && h.vipId !== filter.vipId) continue;
    if (filter?.factionId !== undefined) {
      const node = civView.getNode(h.nodeId);
      const vip = h.vipId > 0 ? vipById.get(h.vipId) : undefined;
      if (node?.factionId !== filter.factionId && vip?.factionId !== filter.factionId) continue;
    }
    filteredHistory.push({
      id: h.id,
      day: h.day,
      category: h.category,
      nodeId: h.nodeId,
      vipId: h.vipId,
      summary: h.summary,
    });
    if (filteredHistory.length >= limit) break;
  }

  const filteredVips: LegendsVipItem[] = [];
  for (const v of vips) {
    if (filter?.vipId !== undefined && v.id !== filter.vipId) continue;
    if (filter?.factionId !== undefined && v.factionId !== filter.factionId) continue;
    if (
      filter?.nodeId !== undefined &&
      v.homeNodeId !== filter.nodeId &&
      v.currentNodeId !== filter.nodeId
    ) {
      continue;
    }
    filteredVips.push({
      id: v.id,
      name: v.name,
      role: v.role,
      factionId: v.factionId,
      homeNodeId: v.homeNodeId,
      currentNodeId: v.currentNodeId,
      alive: v.alive,
      martialSkill: v.martialSkill,
      craftSkill: v.craftSkill,
      scars: [...v.scars],
      history: [...v.history],
    });
    if (filteredVips.length >= limit) break;
  }

  const rumors: LegendsRumorItem[] = [];
  const allRumors = civView.listRumors();
  for (let i = allRumors.length - 1; i >= 0; i--) {
    const r = allRumors[i];
    if (r === undefined) continue;
    if (filter?.nodeId !== undefined && r.subjectNodeId !== filter.nodeId) continue;
    if (filter?.factionId !== undefined && r.snapshotFactionId !== filter.factionId) continue;
    rumors.push({
      id: r.id,
      createdDay: r.createdDay,
      subjectNodeId: r.subjectNodeId,
      headline: r.headline,
      snapshotStatus: r.snapshotStatus,
    });
    if (rumors.length >= limit) break;
  }

  return {
    day: civView.day,
    season: civView.season,
    nodeCount: civView.nodeIds.length,
    activeCaravans: civView.listCaravans().length,
    activeArmies: civView.listArmies().length,
    activeExpeditions: civView.listExpeditions().length,
    totalHistoryEntries: allHistory.length,
    history: filteredHistory,
    vips: filteredVips,
    rumors,
    activeTreaties: civView.listTreaties().map((t) => ({
      id: t.id,
      factionId: t.factionId,
      kind: t.kind,
      expiresDay: t.expiresDay,
      quotaPerSeason: t.quotaPerSeason,
      fulfilledThisSeason: t.fulfilledThisSeason,
    })),
  };
}
