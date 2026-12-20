// room-names.js (v1.127) — ドールハウスの編集画面の、文言。家具の名前・配置ルールの説明(英語)・ボタンの文字。画面にも three.js にも依存しない(Nodeで試験できる)。
//   i18n の辞書(ja.js / en.js)とは、別にした(家具が増えるたびに、辞書の、キーの一致の確認を、こわさないため)。
//   新しい家具を足す時は、FURNITURE_NAMES に、名前を足す(足さなくても、id が、そのまま、表示される)。
export const FURNITURE_NAMES = {
  sofa: ['緑のソファ', 'Green sofa'], sofa2: ['2つ目のソファ', 'Second sofa'], desk: ['パソコンデスク', 'PC desk'], window: ['窓', 'Window'], chair: ['パソコンチェア', 'PC chair'],
  sideTable: ['サイドテーブル', 'Side table'], radio: ['アンティークラジオ', 'Antique radio'], booksF1: ['本の束(ドアの左の本棚用)', 'Books (for the left bookshelf by the door)'], booksF2: ['本の束(ドアの右の本棚用)', 'Books (for the right bookshelf by the door)'], solderKit: ['はんだごて修理セット', 'Soldering repair kit'], lampPumpkin: ['ジャック・オー・ランタン', 'Jack-o’-lantern'], kb: ['MIDIキーボード', 'MIDI keyboard'], synth: ['大きなシンセ', 'Big synth'],
  floorRug: ['手前の敷物', 'Floor rug'], tvCushion: ['床のクッション', 'Floor cushion'], tvStand: ['テレビデオ', 'TV with VCR'], console: ['ゲーム機', 'Game console'], vhsPile: ['ビデオテープの山', 'Pile of tapes'],
  kettle: ['運動マットとケトルベル', 'Mat and kettlebell'], cup: ['コーヒーカップ', 'Coffee cup'], headset: ['ヘッドホン', 'Headphones'], mixer: ['小型ミキサー', 'Mini mixer'], mic: ['卓上マイク', 'Desk mic'],
  clock: ['振り子時計', 'Pendulum clock'], corkBoard: ['コルクボード', 'Cork board'], fairyLights: ['フェアリーライト', 'Fairy lights'], pictureFairy: ['絵(フェアリーライトの下)', 'Picture (under fairy lights)'],
  pictureWindow: ['星の絵', 'Star picture'], windowShelf: ['窓際の小さな棚', 'Small window shelf'], frameLeftCat: ['額(猫・左の壁)', 'Frame (cat, left wall)'], frameFrontMountain: ['額(山)', 'Frame (mountain)'],
  frameFrontSea: ['額(海)', 'Frame (sea)'], frameFrontCat: ['額(猫・手前の壁)', 'Frame (cat, front wall)'], viewB: ['窓の景色B', 'Window view B'], rugRound: ['丸い敷物', 'Round rug'],
  floorLampR: ['スタンドライト', 'Standing lamp'], shelfR: ['大きな本棚', 'Big bookshelf'], shelfF1: ['本棚(ドアの左)', 'Bookshelf (left of door)'], shelfF2: ['本棚(ドアの右)', 'Bookshelf (right of door)'],
  shelfL: ['低い本棚', 'Low bookshelf'], armchair: ['安楽椅子', 'Armchair'], sideTableR: ['小さなテーブル', 'Small table'], plantCorner: ['観葉植物', 'Potted plant'], floorLamp: ['小さなフロアランプ', 'Small floor lamp'],
};
export const furnitureName = (id, lang = 'ja') => { const n = FURNITURE_NAMES[id]; return n ? n[lang === 'en' ? 1 : 0] : String(id); };

export const RULE_TEXT_EN = {
  outOfRoom: 'It would stick out of the room', overlap: 'It would overlap other furniture', doorway: 'The area in front of the door must stay clear',
  openingBlocked: 'Tall furniture can’t go in front of the window', wallItemOnOpening: 'It would cover a window or the door', wallItemOverlap: 'It would overlap another wall decoration',
  wallBlocked: 'Furniture would hide this wall decoration', needsWall: 'This leans against a wall (put it against a wall)', spotBlocked: 'It would block a place where the snowman stands',
  unreachable: 'The snowman could no longer walk there', notOwned: 'You don’t have this yet', needsParent: 'Place the furniture it goes on first (console → TV, lamp → low bookshelf)', notPlaceable: 'This can’t be placed',
};

/** 編集画面の文言。{n} は、置き換え。 */
export const DH_TEXT = {
  ja: {
    title: '🏠 ドールハウス(部屋の模様替え)', hint: '家具や雪だるまをドラッグで移動 ・ 空いた所をドラッグで視点を回す ・ ホイールでズーム',
    rotL: '⟲', rotR: '⟳', rotTip: '回す(R)', stepBtn: '刻み {d}°', stepTip: '回転の刻みを切り替える(45° / 90°)', remove: 'しまう', removeTip: '部屋から外して、しまう(Delete)', undo: '元に戻す', undoTip: '1つ前に戻す(Ctrl+Z)', done: '完了', doneTip: '編集を終わる(Esc)',
    viewTop: '真上', viewObl: '斜め', zoomIn: '＋', zoomOut: '－', stored: 'しまってある家具', storedEmpty: '(ありません)', addTip: '部屋に置く', presets: 'まとめて', presetAll: '全部入り', presetStarter: '初期セット', presetMin: '殺風景',
    sel: '選択中: {n}', snowHeld: '雪だるまをつまんでいます(ホイールで上げ下げ)', fixed: '{n} は、動かせません(部屋そのもの)', needSel: '先に、家具を選んでください', moved: '{n} を動かしました', putBack: '置けないので、元の場所へ戻しました: {r}', full: '{n} を置く場所が、ありません(部屋がいっぱい)',
    added: '{n} を置きました', removed: '{n} をしまいました', cantRemove: '{n} は、しまえません', cantRotate: '{n} は、回せません: {r}', rotated: '{n} を回しました', undone: '元に戻しました', nothingUndo: 'これ以上、戻せません',
    applied: '部屋を、組み替えました', noWallRot: '壁の飾りは、回せません', drag: '{n}: {r}', ok: '置けます',
    windowView: '窓の外の景色', viewA: '夜の都会', viewB: 'ヨーロッパの街', viewSet: '窓の外を「{n}」にしました', decorH: '床と壁紙の色', floorColor: '床', wallColor: '壁紙', decorSet: '{k}を「{n}」にしました', hint2: '壁の飾りは、ドラッグで、どの壁(前面も)へも動かせます(壁の面の側へ視点を回すと、狙いやすい)',
  },
  en: {
    title: '🏠 Dollhouse (redecorate the room)', hint: 'Drag furniture or the snowman · drag empty space to rotate the view · wheel to zoom',
    rotL: '⟲', rotR: '⟳', rotTip: 'Rotate (R)', stepBtn: 'Step {d}°', stepTip: 'Switch the rotation step (45° / 90°)', remove: 'Store', removeTip: 'Take it out of the room (Delete)', undo: 'Undo', undoTip: 'Undo (Ctrl+Z)', done: 'Done', doneTip: 'Finish editing (Esc)',
    viewTop: 'Top', viewObl: 'Angle', zoomIn: '+', zoomOut: '−', stored: 'Stored furniture', storedEmpty: '(none)', addTip: 'Place in the room', presets: 'Presets', presetAll: 'Everything', presetStarter: 'Starter set', presetMin: 'Bare room',
    sel: 'Selected: {n}', snowHeld: 'Holding the snowman (wheel to lift/lower)', fixed: '{n} can’t be moved (part of the room)', needSel: 'Select a piece of furniture first', moved: 'Moved {n}', putBack: 'Can’t go there, so it went back: {r}', full: 'No room to place {n} (the room is full)',
    added: 'Placed {n}', removed: 'Stored {n}', cantRemove: '{n} can’t be stored', cantRotate: 'Can’t rotate {n}: {r}', rotated: 'Rotated {n}', undone: 'Undone', nothingUndo: 'Nothing to undo',
    applied: 'Room rearranged', noWallRot: 'Wall decorations can’t be rotated', drag: '{n}: {r}', ok: 'OK to place',
    windowView: 'View from the window', viewA: 'Night city', viewB: 'European town', viewSet: 'Window view: {n}', decorH: 'Floor & wallpaper colors', floorColor: 'Floor', wallColor: 'Wallpaper', decorSet: '{k}: {n}', hint2: 'Drag wall decorations to any wall, front wall included (rotate the view toward the wall face to aim)',
  },
};
export const dhText = (lang, key, params) => { const d = DH_TEXT[lang === 'en' ? 'en' : 'ja']; let s = d[key] != null ? d[key] : DH_TEXT.ja[key] != null ? DH_TEXT.ja[key] : key; if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v)); return s; };
