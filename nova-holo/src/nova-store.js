// NOVA 养成存档：孵化蛋、合成消耗、家园里的 Q 版角色
// 抽卡数量由 main.js 写在 smkt-pack-binder-v2 里，这里只读不写，避免两边互相覆盖。
import { CARD_POOL } from './cards-config.js';

const BINDER_KEY = 'smkt-pack-binder-v2';
const NOVA_KEY = 'nova-home-v1';

// 合成一只 Q 版角色需要的同名卡数量（另需 1 枚孵化蛋）
export const FUSE_NEED = { common: 3, rare: 5, holo: 5, ultra: 8, secret: 10 };
export const RARITY_CN = { common: '普通', rare: '稀有', holo: '闪耀', ultra: '传说', secret: '秘藏' };
export const EGG_PITY = 5; // 每 5 包必掉 1 枚蛋
export const SCENE_CAP = { room: 4, garden: 6 };

const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
const emit = () => listeners.forEach((fn) => fn());

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
  } catch {
    return fallback;
  }
}

let nova = Object.assign(
  { eggs: 0, packsSinceEgg: 0, starterGiven: false, bonus: {}, spent: {}, pets: [] },
  read(NOVA_KEY, {}),
);

function save() {
  try {
    localStorage.setItem(NOVA_KEY, JSON.stringify(nova));
  } catch {}
  emit();
}

if (!nova.starterGiven) {
  nova.starterGiven = true;
  nova.eggs += 1;
  save();
}

export const getState = () => nova;
export const defById = (id) => CARD_POOL.find((c) => c.id === id);

/** 每张卡：抽到总数、合成已用、当前可用 */
export function cardStock(id) {
  const rec = read(BINDER_KEY, {})?.owned?.[id];
  const owned = rec?.count || 0;
  const total = owned + (nova.bonus[id] || 0);
  const spent = nova.spent[id] || 0;
  // signed：抽到过几张签名卡（隐藏款）
  return { total, spent, free: Math.max(0, total - spent), signed: rec?.signed || 0 };
}

export function canFuse(def) {
  return nova.eggs > 0 && cardStock(def.id).free >= FUSE_NEED[def.rarity];
}

export function sceneCount(scene) {
  return nova.pets.filter((p) => p.scene === scene).length;
}

export function fuse(def) {
  if (!canFuse(def)) return null;
  nova.eggs -= 1;
  nova.spent[def.id] = (nova.spent[def.id] || 0) + FUSE_NEED[def.rarity];
  const scene = sceneCount('room') < SCENE_CAP.room ? 'room' : 'garden';
  const pet = {
    uid: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    id: def.id,
    scene,
    x: 0.3 + Math.random() * 0.4,
    love: 0,
    born: Date.now(),
  };
  nova.pets.push(pet);
  save();
  return pet;
}

export function updatePet(uid, patch) {
  const pet = nova.pets.find((p) => p.uid === uid);
  if (!pet) return;
  Object.assign(pet, patch);
  save();
}

/** 体验礼包：只加在 NOVA 存档里，不改抽卡存档 */
export function grantTrial() {
  for (const def of CARD_POOL) {
    if (['rare', 'holo', 'common'].includes(def.rarity)) {
      nova.bonus[def.id] = (nova.bonus[def.id] || 0) + FUSE_NEED[def.rarity];
    }
  }
  nova.eggs += 3;
  save();
}

/** 开包结算：掉蛋判定，返回本次是否掉蛋 */
export function onPackOpened(maxRank) {
  nova.packsSinceEgg += 1;
  const chance = maxRank >= 4 ? 0.35 : 0.15;
  const drop = nova.packsSinceEgg >= EGG_PITY || Math.random() < chance;
  if (drop) {
    nova.eggs += 1;
    nova.packsSinceEgg = 0;
  }
  save();
  return drop;
}

// 抽卡页写入 binder 后也要刷新展馆数字
window.addEventListener('storage', emit);
