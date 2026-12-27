export function highAccountFit(event) {
  const fit = event.value?.dimensions?.audienceFit;
  return !event.valueStale && Number.isFinite(event.value?.score) && event.value.score >= 70
    && Number.isFinite(fit) && fit >= 60;
}

// Keep uncertain and stale assessments available for later review.
export function radarRelevance(event, categories = []) {
  if (event.followed || event.authored) return { state: 'protected', reason: '已关注或关联创作记录' };
  const value = event.value;
  if (!value || event.valueStale || !Number.isFinite(value.score))
    return { state: 'pending', reason: '等待有效的账号价值评估' };
  const fit = value.dimensions?.audienceFit;
  const classified = [value.category, event.tags?.category].some(
    category => category && category !== '未分类' && categories.includes(category));
  if (highAccountFit(event)) return { state: 'relevant', reason: '创作价值和账号匹配度均达标' };
  if (Number.isFinite(fit) && fit < 40 && (value.score < 40 || (!classified && value.score < 60)))
    return { state: 'excluded', reason: '账号匹配度低且价值评分偏低' };
  if (classified && value.score >= 60) return { state: 'relevant', reason: '符合账号分类与价值门槛' };
  return { state: 'observe', reason: '保留观察，等待更多证据或重新评估' };
}
