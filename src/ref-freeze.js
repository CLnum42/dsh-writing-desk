/**
 * 文献元数据的「冻结」定义（快照 vs 当前文献共用的一份字段清单）。
 * 纯数据与纯函数：不依赖任何领域模块，versions（快照）与 zotero-sync（同步）都从这里取。
 */

/** 书目元数据字段（变化时触发「元信息有更新」，比较与哈希只看这些字段；集合归属另算）。 */
export const REF_META_FIELDS = [
  'title', 'itemType', 'creators', 'date', 'publication', 'publicationTitle', 'publisher', 'place',
  'volume', 'issue', 'pages', 'DOI', 'url', 'abstractNote', 'tags', 'citationKey', 'shortTitle', 'language',
]

/** 冻结进版本快照的文献表：只留书目与来源字段，去掉同步状态。 */
export function frozenRefsOf(refs) {
  return (Array.isArray(refs) ? refs : []).filter(r => r && r.key).map(r => {
    const out = {}
    for (const k of REF_META_FIELDS) out[k] = r[k]
    out.key = r.key
    out.collectionKeys = Array.isArray(r.collectionKeys) ? [...r.collectionKeys] : []
    // 标记这条文献含本地修正：按版本导出时这些字段不能被 Zotero 原始引文覆盖，需走本地格式化
    if (r.localCorrected || (r.localOverrides && Object.keys(r.localOverrides).length)) out.localCorrected = true
    return out
  })
}
