export const COLOR_NAMES = {
  red: '紅色',
  yellow: '黃色',
  green: '綠色',
  blue: '藍色',
  pink: '粉紅',
  teal: '青藍',
  orange: '橘色',
  purple: '紫色',
  wild: '萬用',
};

export const TEAM_NAMES = ['紅隊', '藍隊', '綠隊', '黃隊'];

export const VALUE_META = {
  skip:          { glyph: '⊘', corner: '⊘', sub: '跳過', label: '跳過' },
  reverse:       { glyph: '⇄', corner: '⇄', sub: '反轉', label: '反轉' },
  draw1:         { glyph: '+1', corner: '+1', sub: '', label: '+1' },
  draw2:         { glyph: '+2', corner: '+2', sub: '', label: '+2' },
  draw4:         { glyph: '+4', corner: '+4', sub: '', label: '+4' },
  draw5:         { glyph: '+5', corner: '+5', sub: '', label: '+5' },
  skipAll:       { glyph: '⊘⊘', corner: '⊘⊘', sub: '全跳', label: '跳過全員' },
  discardAll:    { glyph: '✦', corner: 'ALL', sub: '全丟', label: '丟棄同色' },
  flip:          { glyph: '⟳', corner: 'FLIP', sub: '翻面', label: 'FLIP 翻面' },
  wild:          { glyph: 'W', corner: 'W', sub: '變色', label: '萬用變色' },
  wild2:         { glyph: '+2', corner: '+2', sub: '萬用', label: '萬用 +2' },
  wild4:         { glyph: '+4', corner: '+4', sub: '萬用', label: '萬用 +4' },
  wild6:         { glyph: '+6', corner: '+6', sub: '萬用', label: '萬用 +6' },
  wild10:        { glyph: '+10', corner: '+10', sub: '萬用', label: '萬用 +10' },
  wildReverse4:  { glyph: '⇄+4', corner: '⇄+4', sub: '反轉', label: '反轉 +4' },
  wildRoulette:  { glyph: '◎', corner: '◎', sub: '輪盤', label: '顏色輪盤' },
  wildDrawColor: { glyph: '+色', corner: '+色', sub: '抽色', label: '抽到指定色' },
  wildReverse:   { glyph: '⇄', corner: '⇄', sub: '萬用', label: '萬用反轉' },
  wildSkip:      { glyph: '⊘', corner: '⊘', sub: '萬用', label: '萬用跳過' },
  wildSkip2:     { glyph: '⊘×2', corner: '⊘2', sub: '雙跳', label: '雙重跳過' },
  wildTarget2:   { glyph: '🎯+2', corner: '🎯2', sub: '指定', label: '指定 +2' },
  wildSwap:      { glyph: '⇆', corner: 'SWAP', sub: '換牌', label: '強制換牌' },
  // Attack
  hit2:          { glyph: '⚡×2', corner: 'H2', sub: '按2次', label: 'Hit 2' },
  wildFire:      { glyph: '🔥', corner: 'FIRE', sub: '連射', label: 'Hit Fire' },
  wildAllHit:    { glyph: '💥', corner: 'ALL', sub: '全員按', label: '全員發牌' },
  tradeHands:    { glyph: '⇄', corner: '換手', sub: '交換', label: '交換手牌' },
  // Flex
  flexAll1:      { glyph: '⚡+1', corner: 'F+1', sub: '全體+1', label: '彈性全體 +1' },
  flexSkip2:     { glyph: '⚡⊘2', corner: 'F⊘2', sub: '跳2人', label: '彈性雙跳' },
  flexDraw2:     { glyph: '⚡+2', corner: 'F+2', sub: '彈性', label: '彈性 +2' },
  flexBonus:     { glyph: '⚡★', corner: 'F★', sub: '再出', label: '彈性再出一回' },
  wildAllFlip:   { glyph: '⚡⟳', corner: '翻能', sub: '全員翻', label: '萬用全員翻能力' },
  // Party
  pointTaken:    { glyph: '👆', corner: '指認', sub: '指認', label: '全員指認' },
  drawnTogether: { glyph: '🔗', corner: '綁定', sub: '共同體', label: '命運共同體' },
  // Dare
  dare:          { glyph: '🎲', corner: 'DARE', sub: '大冒險', label: '大冒險' },
  wildDare:      { glyph: '🎲4', corner: 'DARE', sub: '萬用', label: '萬用大冒險' },
};

export function formatFace(face) {
  if (!face) return '未知牌';
  const v = VALUE_META[face.value]?.label || face.value;
  if (face.color === 'wild') return v;
  return `${COLOR_NAMES[face.color] || face.color} ${v}`;
}

export const MODE_RULES = {
  classic: [
    '紅黃藍綠 0–9、跳過、反轉、+2、萬用變色、萬用 +4。',
    '手牌剩 2 張輪到你時請按「UNO!」，忘記喊被對手抓包會罰抽 2 張。',
    '下家可對萬用 +4 提出質疑：若出牌者有同色牌則改由出牌者抽 4 張，否則質疑者抽 6 張。',
  ],
  noMercy: [
    '168 張暴力牌組！+2、+4、+6、+10 皆可往上疊加（數值 ≥ 目前累計門檻）。',
    '打出「0」全員依方向傳手牌；打出「7」指定一人交換手牌。',
    '仁慈規則：手牌達到 25 張立即淘汰出局！含「丟棄同色所有牌」與「跳過全員」。',
  ],
  flip: [
    '每張牌皆有「淺面」與「深面」雙重屬性，並可看到對手手牌的另一面。',
    '打出 FLIP 牌時，全場觸發 3D 翻轉並切換明亮／暗黑主題。',
    '深面包含高懲罰牌：+5、跳過全員、萬用抽到指定顏色。',
  ],
  allWild: [
    '整副 112 張牌皆為萬用牌，無須配對顏色或數字，每回合皆可出牌。',
    '包含萬用反轉、跳過、雙重跳過、+2、+4、指定目標 +2 與強制換牌。',
  ],
  liar: [
    '可開啟「蓋牌吹牛」並口頭宣告任何合法牌面，宣告效果立即生效不卡節奏。',
    '所有其他玩家有 4 秒反應視窗（或在下家出牌前）可按「抓包！」。',
    '抓包成功（說謊）：還原動作並由出牌者罰抽 4 張；冤枉好人則質疑者罰抽 2 張。',
  ],
  teams: [
    '預設 2v2 組隊，隊友坐對面，點擊隊友頭像可查看其完整手牌並點擊「建議出牌」。',
    '輪到自己時可使用「傳牌給隊友」（每人每局限 3 次，手牌需 > 2 張，消耗本回合）。',
    '任一隊友率先出完手牌，全隊即刻獲勝！',
  ],
  attack: [
    '抽牌改為點擊中央「發牌機」，會震動並隨機噴出 0 張（驚喜空發！）到多張牌（暴擊連發！）。',
    '包含 Hit 2（下家連按 2 次）、Hit Fire（按到噴牌為止）、全員發牌與交換手牌。',
  ],
  flex: [
    '加入雙色「彈性牌」，兩種顏色都能配對！',
    '每位玩家有一張綠／紅「能力牌」：綠面時開啟「啟動彈性」打出彈性牌可發動強力效果（全體+1、跳兩人、再出一回合），用完翻紅；全員翻紅時同時重置回綠面。',
  ],
  party: [
    '支援最多 12 人大廳，預設開啟「同牌搶出（Speed Play）」。',
    '「全員指認」讓大家同時指認一人，最高票罰抽 2 張；「命運共同體」綁定兩位玩家同步抽牌！',
  ],
  dare: [
    '打出 Dare（罰 2 張）或萬用 Dare（罰 4 張），下家可選擇「接受隨機真心話／大冒險挑戰」或「直接罰抽」。',
    '採榮譽制：完成後由其他玩家 5 秒內投票確認是否通過。',
  ],
};
