import { reversePolicyLabel } from '/js/ui/roomPolicy.js';
// The room directory is authoritative; announcements keep only a room reference.
export function recruitRoomLabel(ref, directory) {
  const room = directory?.rooms?.find(r => r.code === ref.code && r.node === ref.node);
  if (!room) return directory?.partial || !directory ? '人数暂不可用' : '已停止招募';
  const count = room.humans ?? room.playerCount ?? room.players?.length;
  const capacity = room.maxSeats ?? room.maxPlayers ?? 4;
  if (!Number.isFinite(count) || count < 0 || !Number.isFinite(capacity) || capacity <= 0) return '人数暂不可用';
  const details = [reversePolicyLabel(room)];
  if (room.random === true) {
    details.push('无限火力');
    const variant = { blitz: '快速突袭', endurance: '持久鏖战', marathon: '最长时赛' }[room.variant];
    if (variant) details.push(variant);
  } else if (room.mode === 'coop' || room.random === false) details.push('常规模式');
  else if (room.mode === 'solo') details.push('单人模式');
  const difficulty = { FUNNY: '标准模拟', NORMAL: '险境模拟', HARD: '绝境模拟', ABYSS: '终极模拟' }[room.difficulty];
  if (difficulty) details.push(difficulty);
  details.push(`当前人数 ${count}/${capacity}`);
  return details.join(' · ');
}
