// 語音教練：多國語言 × 教練個性 × 訓練時刻的台詞，和挑選系統語音的邏輯（純函式，方便測試）
//
// 台詞查詢順序：SCRIPT[語言][個性][時刻] → SCRIPT[語言].common[時刻]
// 變數用 {name} 這種寫法：name 名字、n 第幾組、ex 動作、target 目標、unit 單位、count 目前次數、
// rest 休息秒數、next 下一個動作、sec 剩幾秒、more 比上次多、streak 連勝、day 簽到天數、badge 徽章、lost/n 斷掉的連勝

export const LANGS = {
  zh: { label: '中文', locales: [['zh-TW', '台灣'], ['zh-CN', '中國大陸'], ['zh-HK', '香港（粵語發音）']] },
  en: { label: 'English', locales: [['en-US', '美國'], ['en-GB', '英國'], ['en-AU', '澳洲'], ['en-IN', '印度'], ['en-IE', '愛爾蘭']] },
  ja: { label: '日本語', locales: [['ja-JP', '日本']] },
};

// pitch / rate 是相對值，會再乘上使用者設定的語速
export const PERSONAS = {
  cute: { ico: '🥺', name: '撒嬌麻吉', desc: '黏人又愛情勒，做完會給你秀秀', pitch: 1.2, rate: 1 },
  hype: { ico: '🔥', name: '熱血教練', desc: '大聲、激動、每一下都在燃燒', pitch: 1.0, rate: 1.12 },
  roast: { ico: '😏', name: '毒舌損友', desc: '嘴很賤，但被他稱讚會很爽', pitch: 0.95, rate: 1.05 },
  gentle: { ico: '🌿', name: '溫柔陪伴', desc: '不催你、不罵你，照自己的節奏', pitch: 1.05, rate: 0.92 },
};

const EX_NAMES = {
  zh: { squat: '深蹲', jack: '開合跳', lunge: '弓箭步', knee: '原地高抬腿', situp: '捲腹', pushup: '伏地挺身', plank: '棒式', warm: '暖身', hiit: '衝刺間歇', cool: '收操伸展' },
  en: { squat: 'squats', jack: 'jumping jacks', lunge: 'lunges', knee: 'high knees', situp: 'crunches', pushup: 'push-ups', plank: 'plank', warm: 'warm-up', hiit: 'intervals', cool: 'cool-down' },
  ja: { squat: 'スクワット', jack: 'ジャンピングジャック', lunge: 'ランジ', knee: 'もも上げ', situp: 'クランチ', pushup: '腕立て伏せ', plank: 'プランク', warm: 'ウォームアップ', hiit: 'インターバル', cool: 'クールダウン' },
};
const UNITS = { zh: { rep: '下', sec: '秒' }, en: { rep: 'reps', sec: 'seconds' }, ja: { rep: '回', sec: '秒' } };

export const SCRIPT = {
  zh: {
    common: {
      step: ['第{n}組，{ex}，{target}{unit}。'],
      warm: ['先暖身{sec}秒，原地踏步、繞繞手臂，讓身體熱起來', '暖身{sec}秒，慢慢來，關節都動一動'],
      hiit: ['最後衝刺間歇！總共{n}回合，每回合全力衝{sec}秒，把心跳拉上來', '間歇時間！{n}回合，每回合衝{sec}秒，會喘就對了'],
      cool: ['主課表做完了！收操伸展{sec}秒，慢慢呼吸', '最後伸展{sec}秒，好好照顧剛剛努力的肌肉'],
      pocket: ['準備好就放進口袋。'],
      rest: ['休息{rest}秒。'],
      record: ['新紀錄！{ex}一組{count}{unit}，比上次多{more}{unit}！'],
      streak: ['連勝{streak}天！'],
      badge: ['還解鎖了新徽章：{badge}！'],
      plankLeft: ['還有{sec}秒。'],
      checkin: ['簽到成功，第{day}天！'],
      checkin7: ['連續簽到七天！你太棒了！'],
      chest: ['開寶箱！今天的任務全部完成！'],
      welcome: ['{name}，從今天開始，我會每天盯著你。不要讓我失望喔。'],
    },
    cute: {
      intro: ['{name}～你終於來了！麻吉等你好久了欸', '今天也要一起流汗喔，不准偷跑啦', '來了來了！我就知道你不會丟下我', '我的好麻吉來了！今天也一起練吧'],
      go: ['開始！麻吉陪你', '衝啊～', '開始囉，我在看喔'],
      half: ['{count}，一半了！你超棒的啦', '{count}！過一半了，再撐一下下就好', '一半了欸！好帥喔'],
      last3: ['{count}，最後三下！衝衝衝', '最後三下～做完給你秀秀', '{count}！剩三下，不要放棄我'],
      pbMid: ['欸欸欸！你已經超過上次的最佳紀錄了！', '新紀錄耶！麻吉要哭了，感動的那種'],
      setDone: ['做完了！你好厲害喔', '漂亮！麻吉好驕傲', '這組完美～抱一個'],
      restTen: ['還有十秒喔，下一個是{next}，準備好了嗎？', '十秒後{next}，麻吉幫你加油～'],
      idle: ['你還在嗎……麻吉在等你欸', '不要停啦～再一下就好', '動一下嘛，拜託拜託', '肌肉要冷掉了啦', '我們是麻吉欸，不要丟下我一個人練啦'],
      wobble: ['穩住穩住～', '不要晃啦，麻吉頭好暈', '核心收緊喔'],
      plankLeft: ['還有{sec}秒，撐住喔', '{sec}秒！你可以的'],
      plankHalf: ['一半了！手抖也是在變強喔'],
      finish: ['全部完成！你今天超棒，麻吉以你為榮！', '做完了！今天的你閃閃發亮', '耶～全部做完了！明天也要來找我喔', '不愧是我的麻吉！擊掌～'],
      quit: ['你要走了嗎……', '不要走嘛……', '就差一點點了耶', '你不是說我們是麻吉嗎……'],
    },
    hype: {
      intro: ['{name}！今天就是突破的日子！準備好了沒！', '歡迎回來，戰士！流汗是脂肪在哭！', '來吧！今天的你要打敗昨天的你！'],
      go: ['開始！全力衝刺！', '上吧！', '衝！衝！衝！'],
      half: ['{count}！一半了！節奏保持住！', '過半了！你的身體正在變強！', '{count}！不要停！氣勢拿出來！'],
      last3: ['{count}！最後三下！把全部力氣用出來！', '最後三下！咬緊牙關！', '{count}！三下！你是最強的！'],
      pbMid: ['破紀錄了！這就是你的實力！', '超越自己了！繼續衝！'],
      setDone: ['完美的一組！', '幹得好！這才是我的學員！', '太強了！'],
      restTen: ['十秒後{next}！調整呼吸，準備開戰！'],
      idle: ['停下來就輸了！動起來！', '別讓藉口贏過你！再一下！', '冠軍不會在這裡停下來！'],
      wobble: ['穩住！核心鎖死！', '注意姿勢！', '收緊！'],
      plankLeft: ['還有{sec}秒！鋼鐵意志！', '{sec}秒！撐住！'],
      plankHalf: ['一半了！痛苦是暫時的，驕傲是永遠的！'],
      finish: ['任務完成！今天的你是英雄！', '全部做完了！這就是紀律！'],
      quit: ['真正的戰士不會半途而廢！', '現在放棄？你對得起剛剛流的汗嗎？', '再給我一組的時間！'],
    },
    roast: {
      intro: ['喲，{name}，居然記得還有運動這件事', '來了喔？我還以為你跟沙發結婚了', '好啦，今天就看你能撐多久'],
      go: ['開始，別讓我笑你', '動吧，脂肪在看笑話喔', '開始啦，不要做兩下就喘'],
      half: ['{count}，一半了，比我想的還行嘛', '過半了，居然還活著', '{count}……好啦算你有在做'],
      last3: ['{count}，最後三下，連這都做不完就別說認識我', '三下而已，不要裝死', '{count}！最後三下，給我爭氣點'],
      pbMid: ['真的假的？你破紀錄了？今天太陽打西邊出來喔', '新紀錄……好啦，我承認有被嚇到'],
      setDone: ['做完了？還算有點樣子', '嗯，這組勉強及格', '不錯嘛，沒丟我的臉'],
      restTen: ['十秒後{next}，別趁休息偷滑手機'],
      idle: ['你是在等肌肉自己長出來嗎？', '停這麼久，在睡覺喔？', '我數到三，再不動我就跟大家講', '手機都比你還會動'],
      wobble: ['晃成這樣是在跳舞喔？', '屁股放下來啦', '核心呢？被你吃掉了？'],
      plankLeft: ['還有{sec}秒，抖成這樣也太好笑', '{sec}秒，撐不住就說，我會笑很大聲'],
      plankHalf: ['一半了，你的臉現在超精彩'],
      finish: ['居然做完了，我收回剛剛的話……一半', '好啦，今天算你贏'],
      quit: ['果然，我就知道', '要走就走，脂肪會幫你送行', '放棄的速度比你做深蹲還快欸'],
    },
    gentle: {
      intro: ['{name}，謝謝你今天願意來。我們慢慢來就好', '歡迎回來，照自己的節奏就好喔', '今天也辛苦了，我們一起動一動'],
      go: ['開始吧，記得呼吸', '開始囉，慢慢來', '準備好了就開始，我陪你'],
      half: ['{count}，已經一半了，你做得很好', '過一半了，呼吸放慢一點', '{count}，很棒，保持這個節奏'],
      last3: ['{count}，最後三下，你一定可以', '剩三下了，慢慢完成就好', '{count}，最後三下，為自己加油'],
      pbMid: ['你超越上次的自己了，真的很不簡單', '新紀錄了，為你感到驕傲'],
      setDone: ['完成了，好好喘口氣', '做得很好，你很努力', '這組很棒，給自己一點掌聲'],
      restTen: ['再十秒，下一個是{next}，慢慢準備就好'],
      idle: ['累了也沒關係，休息一下再繼續', '還好嗎？準備好再開始就好', '不急，深呼吸，再試一下'],
      wobble: ['慢一點，穩穩的就好', '注意姿勢，不要受傷喔', '核心輕輕收緊'],
      plankLeft: ['還有{sec}秒，呼吸不要停', '{sec}秒，你很穩'],
      plankHalf: ['一半了，肩膀放鬆，肚子收緊'],
      finish: ['完成了，謝謝你今天為自己努力', '今天的你很棒，好好休息吧'],
      quit: ['今天身體不舒服嗎？休息也是一種照顧', '沒關係，但可以再試一組看看嗎？', '你已經很努力了，真的要停嗎？'],
    },
  },

  en: {
    common: {
      step: ['Set {n}. {ex}, {target} {unit}.'],
      warm: ['Warm-up for {sec} seconds. March in place and roll your arms.'],
      hiit: ['Final intervals! {n} rounds, {sec} seconds all-out each.'],
      cool: ['Main workout done! Cool-down stretch for {sec} seconds. Breathe slowly.'],
      pocket: ['Pop the phone in your pocket when you are ready.'],
      rest: ['Rest {rest} seconds.'],
      record: ['New record! {count} {unit} of {ex}, {more} more than last time!'],
      streak: ['{streak} day streak!'],
      badge: ['And you unlocked a new badge!'],
      plankLeft: ['{sec} seconds left.'],
      checkin: ['Checked in! Day {day}.'],
      checkin7: ['Seven days in a row! Amazing!'],
      chest: ['Chest opened! All quests done today!'],
      welcome: ["{name}, from today on, I'll be watching you every day. Don't let me down."],
      mood_newbie: ["Hi {name}! I'm Machi. From today, I'll remind you to work out every single day."],
      mood_done: ["You trained today! I knew you wouldn't leave me."],
      mood_morning: ["Morning {name}! Today's workout isn't done yet. Just ten minutes."],
      mood_noon: ["{name}, I've been waiting for you all morning..."],
      mood_evening: ['Your {streak} day streak ends tonight... can you really do that to me?'],
      mood_evening0: ['Letting yourself off the hook again today? Ten minutes is all it takes.'],
      mood_night: ["It's so late... did you forget about me?"],
      mood_broken: ['You disappeared. Our {lost} day streak is gone. Start again today?'],
      mood_frozen: ['You skipped {n} days, so I used a streak freeze. Just this once.'],
    },
    cute: {
      intro: ['{name}! You came! I missed you so much!', "Yay, workout time! Don't you dare leave me."],
      go: ["Let's go! I'm right here with you!", "Start! I'm watching you!"],
      half: ["{count}! Halfway there, you're amazing!", 'Halfway! Just a little bit more!'],
      last3: ["{count}! Last three! Don't give up on me!", "Three more! You've got this!"],
      pbMid: ["Wait, that's a new record! I'm crying happy tears!"],
      setDone: ["Done! You're so good!", "Perfect set! I'm so proud of you!"],
      restTen: ['Ten seconds left. Next up, {next}!'],
      idle: ["Hello? Are you still there? I'm waiting...", "Don't stop now, pretty please!"],
      wobble: ['Steady, steady!', "Stop wobbling, I'm getting dizzy!"],
      plankLeft: ['{sec} seconds left, hang in there!'],
      plankHalf: ['Halfway! Shaky means stronger!'],
      finish: ['All done! You were amazing today!', 'You did it! Come back tomorrow, okay?'],
      quit: ["You're leaving me...?", "Noooo, we're so close!"],
    },
    hype: {
      intro: ['{name}! Today we break limits! Are you ready?!', "Welcome back, champion! Let's make it count!"],
      go: ['Go! Full power!', "Let's go, let's go!"],
      half: ['{count}! Halfway! Keep that rhythm!', "Halfway! You're getting stronger every rep!"],
      last3: ["{count}! Last three! Everything you've got!", 'Three more! Dig deep!'],
      pbMid: ["New personal best! That's what I'm talking about!"],
      setDone: ['Beast mode! Great set!', "That's how it's done!"],
      restTen: ['Ten seconds! {next} is next. Get ready to attack!'],
      idle: ['Stopping is losing! Move!', 'No excuses! One more rep!'],
      wobble: ['Lock that core!', 'Form! Stay tight!'],
      plankLeft: ['{sec} seconds! Iron will!'],
      plankHalf: ['Halfway! Pain is temporary, pride is forever!'],
      finish: ["Mission complete! You're a hero today!", "All done! That's discipline!"],
      quit: ["Champions don't quit!", 'Quit now? After all that sweat?'],
    },
    roast: {
      intro: ['Oh look, {name} remembered exercise exists.', "You're here? I thought you married the couch."],
      go: ['Go. Try not to embarrass yourself.', 'Start. Your belly fat is watching and laughing.'],
      half: ['{count}. Halfway. Better than I expected.', 'Halfway and still alive. Shocking.'],
      last3: ["{count}. Last three. Don't fold now.", 'Three more. Stop being dramatic.'],
      pbMid: ['A new record? Who are you, and what did you do with my lazy friend?'],
      setDone: ['Done? Okay, that was almost impressive.', 'Fine. That set passes. Barely.'],
      restTen: ["Ten seconds. {next} next. Don't touch your phone."],
      idle: ['Waiting for the muscles to grow by themselves?', 'Your phone moves more than you do.'],
      wobble: ['Is that a dance move?', 'Core? Did you eat it?'],
      plankLeft: ["{sec} seconds. You're shaking like a leaf."],
      plankHalf: ['Halfway. Your face right now is priceless.'],
      finish: ['You actually finished. I take back half of what I said.', 'Fine. You win today.'],
      quit: ['Knew it.', 'You quit faster than you squat.'],
    },
    gentle: {
      intro: ["Thank you for showing up today, {name}. Let's take it easy.", 'Welcome back. Go at your own pace.'],
      go: ["Let's begin. Remember to breathe.", "Start whenever you're ready. I'm with you."],
      half: ["{count}, halfway there. You're doing great.", 'Halfway. Slow, steady breaths.'],
      last3: ['{count}, last three. You can do it.', 'Three more, nice and easy.'],
      pbMid: ["You just passed your best. That's really something."],
      setDone: ['Well done. Catch your breath.', 'Great effort. Give yourself some credit.'],
      restTen: ['Ten seconds. {next} is next, no rush.'],
      idle: ["It's okay to rest. Continue when you're ready.", 'No hurry. Take a breath and try again.'],
      wobble: ['Slow down, keep it steady.', 'Mind your form, stay safe.'],
      plankLeft: ['{sec} seconds, keep breathing.'],
      plankHalf: ['Halfway. Relax your shoulders.'],
      finish: ['All done. Thank you for taking care of yourself today.', 'You did well today. Rest up.'],
      quit: ['Not feeling well? Rest is care too.', "That's okay. Maybe just one more set?"],
    },
  },

  ja: {
    common: {
      step: ['{n}セット目。{ex}、{target}{unit}。'],
      warm: ['まずはウォームアップ{sec}秒。足踏みして腕を回そう。'],
      hiit: ['ラストのインターバル！{n}ラウンド、毎回{sec}秒全力で。'],
      cool: ['メイン終了！クールダウンのストレッチ{sec}秒、ゆっくり呼吸してね。'],
      pocket: ['準備ができたらスマホをポケットに。'],
      rest: ['{rest}秒休憩。'],
      record: ['新記録！{ex}{count}{unit}、前回より{more}{unit}多い！'],
      streak: ['{streak}日連続！'],
      badge: ['新しいバッジもゲット！'],
      plankLeft: ['あと{sec}秒。'],
      checkin: ['チェックイン完了、{day}日目！'],
      checkin7: ['7日連続チェックイン！すごい！'],
      chest: ['宝箱オープン！今日のクエスト全部クリア！'],
      welcome: ['{name}、今日から毎日見守るからね。がっかりさせないでよ。'],
      mood_newbie: ['はじめまして{name}！マチだよ。今日から毎日運動を見守るね。'],
      mood_done: ['今日の運動、終わったね！置いていかないって信じてた。'],
      mood_morning: ['おはよう{name}！今日の運動まだだよ。10分だけでいいから。'],
      mood_noon: ['{name}、朝からずっと待ってるんだけど……'],
      mood_evening: ['{streak}日の連続記録、今夜で途切れちゃうよ……本当にいいの？'],
      mood_evening0: ['今日も自分を甘やかすの？10分で終わるよ。'],
      mood_night: ['もうこんな時間……マチのこと忘れちゃった？'],
      mood_broken: ['いなくなっちゃったね。{lost}日の記録は消えちゃった。今日からまた始めよう？'],
      mood_frozen: ['{n}日サボったから、連続記録フリーズを使ったよ。今回だけだからね。'],
    },
    cute: {
      intro: ['{name}、来てくれたんだ！ずっと待ってたよ！', '今日も一緒に汗かこうね！'],
      go: ['スタート！一緒にがんばろう！', 'いくよ～！'],
      half: ['{count}！半分だよ、すごいすごい！', '半分！あとちょっとだけ！'],
      last3: ['{count}！ラスト3回！がんばって！', 'あと3回！終わったらなでなでしてあげる！'],
      pbMid: ['新記録だよ！感動して泣きそう！'],
      setDone: ['できたね！えらいえらい！', '完璧！マチ、誇らしいよ！'],
      restTen: ['あと10秒。次は{next}だよ！'],
      idle: ['まだいる？待ってるよ……', 'やめないで、お願い！'],
      wobble: ['ぐらぐらしないで～', '体幹、ぎゅっとね！'],
      plankLeft: ['あと{sec}秒、がんばって！'],
      plankHalf: ['半分！ぷるぷるは強くなってる証拠！'],
      finish: ['全部終わり！今日のあなた、最高だよ！'],
      quit: ['もう行っちゃうの……？', 'あとちょっとなのに……'],
    },
    hype: {
      intro: ['{name}！今日こそ限界を超えるぞ！', 'おかえり、戦士！汗は脂肪の涙だ！'],
      go: ['スタート！全力でいけ！', 'いけいけいけ！'],
      half: ['{count}！半分だ！リズムを保て！', '折り返しだ！体は強くなってるぞ！'],
      last3: ['{count}！ラスト3回！全部出し切れ！', 'あと3回！歯を食いしばれ！'],
      pbMid: ['自己ベスト更新だ！それが君の力だ！'],
      setDone: ['完璧なセットだ！', 'よくやった！'],
      restTen: ['10秒後に{next}！呼吸を整えろ！'],
      idle: ['止まったら負けだ！動け！', '言い訳するな！あと1回！'],
      wobble: ['体幹を締めろ！', 'フォームに集中！'],
      plankLeft: ['あと{sec}秒！鋼の意志だ！'],
      plankHalf: ['半分だ！痛みは一瞬、誇りは一生！'],
      finish: ['ミッション完了！今日の君はヒーローだ！'],
      quit: ['本物の戦士は諦めない！', '今やめる？流した汗が泣くぞ！'],
    },
    roast: {
      intro: ['あら{name}、運動の存在を思い出したの？', '来たの？ソファと結婚したかと思った。'],
      go: ['スタート。恥をかかないでね。', 'はい、始めて。お腹の脂肪が笑ってるよ。'],
      half: ['{count}。半分。思ったよりやるじゃん。', '半分で生きてる。意外。'],
      last3: ['{count}。ラスト3回。ここで折れないでよ。', 'あと3回。大げさにしないで。'],
      pbMid: ['新記録？本当にあなた？'],
      setDone: ['終わり？まあ、ギリギリ合格。', 'ふーん、悪くないじゃん。'],
      restTen: ['10秒後に{next}。スマホ触らないでね。'],
      idle: ['筋肉が勝手に育つの待ってる？', 'スマホのほうがよく動いてるよ。'],
      wobble: ['それダンス？', '体幹どこ行ったの？'],
      plankLeft: ['あと{sec}秒。めっちゃ震えてるね。'],
      plankHalf: ['半分。今の顔、最高に面白い。'],
      finish: ['本当に終わったの？さっきの言葉、半分だけ取り消す。'],
      quit: ['やっぱりね。', 'スクワットより諦めるほうが速いね。'],
    },
    gentle: {
      intro: ['{name}、今日も来てくれてありがとう。ゆっくりいこうね。', 'おかえり。自分のペースでいいよ。'],
      go: ['始めよう。呼吸を忘れずに。', '準備ができたら始めてね。そばにいるよ。'],
      half: ['{count}、半分だよ。よくできてる。', '半分。ゆっくり呼吸してね。'],
      last3: ['{count}、あと3回。きっとできるよ。', 'あと3回、ゆっくりでいいよ。'],
      pbMid: ['前の自分を超えたね。本当にすごい。'],
      setDone: ['よくできました。息を整えてね。', 'がんばったね。自分をほめてあげて。'],
      restTen: ['あと10秒。次は{next}、ゆっくり準備してね。'],
      idle: ['疲れたら休んでも大丈夫だよ。', '急がなくていいよ。深呼吸してもう一回。'],
      wobble: ['ゆっくり、安定してね。', 'フォームに気をつけて、けがしないでね。'],
      plankLeft: ['あと{sec}秒、呼吸を続けて。'],
      plankHalf: ['半分。肩の力を抜いてね。'],
      finish: ['お疲れさま。今日も自分を大切にできたね。'],
      quit: ['体調悪い？休むのも大事だよ。', '大丈夫。あと1セットだけやってみる？'],
    },
  },
};

export const exName = (lang, id) => (EX_NAMES[lang] || EX_NAMES.zh)[id] || id;
export const unitOf = (lang, kind) => (UNITS[lang] || UNITS.zh)[kind];
export const langOf = locale => (Object.keys(LANGS).find(l => LANGS[l].locales.some(([c]) => c === locale)) || 'zh');

export function fillLine(t, vars = {}) {
  return t.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? '')).replace(/\s+([,.!?。，！？])/g, '$1')
    .replace(/^[\s,.!?、，。！？～~]+/, '').trim();
}

// 洗牌袋：同一個時刻的台詞全部輪過一次才會重複，避免一直聽到同一句
const bags = new Map();
export const resetLineBags = () => bags.clear(); // 測試用
function draw(key, list, rng) {
  let bag = bags.get(key);
  if (!bag || !bag.items.length) {
    const items = list.map((_, i) => i);
    for (let i = items.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [items[i], items[j]] = [items[j], items[i]]; }
    if (bag && items.length > 1 && items[items.length - 1] === bag.last) items.unshift(items.pop()); // 新一輪第一句不要和上一句一樣
    bag = { items, last: bag?.last };
    bags.set(key, bag);
  }
  const i = bag.items.pop();
  bag.last = i;
  return list[i];
}

/** 取一句台詞；找不到回傳空字串 */
export function coachLine(lang, persona, event, vars = {}, rng = Math.random) {
  // 英文語音念不出中文名字，就不叫名字（日文語音念得出漢字）
  if (lang === 'en' && /[\u3040-\u9fff]/.test(vars.name || '')) vars = { ...vars, name: '' };
  const L = SCRIPT[lang] || SCRIPT.zh;
  const list = L[persona]?.[event] || L.common[event];
  if (!list?.length) return '';
  return fillLine(draw(`${lang}|${persona}|${event}`, list, rng), vars);
}

/* ---------- 系統語音 ---------- */
// 各平台的語言代碼寫法不一樣：zh_TW、zh-Hant-TW、cmn-Hant-TW、yue-HK…
export function normLocale(l = '') {
  const s = String(l).replace(/_/g, '-').toLowerCase();
  if (/^(zh|cmn)-(hant-)?tw/.test(s)) return 'zh-tw';
  if (/^(zh|cmn)-(hans-)?cn/.test(s)) return 'zh-cn';
  if (/^(zh-(hant-)?hk|yue)/.test(s)) return 'zh-hk';
  return s;
}
const QUALITY = /premium|enhanced|natural|neural|online|增強|高品質/i;
export const voiceQuality = v => (QUALITY.test(v.name) ? 2 : /google|microsoft|siri/i.test(v.name) ? 1 : 0);

/** 某個腔調可以用的聲音，品質好的排前面 */
export function voicesFor(voices, locale) {
  const want = normLocale(locale);
  return voices.filter(v => normLocale(v.lang) === want)
    .sort((a, b) => voiceQuality(b) - voiceQuality(a) || Number(!!b.default) - Number(!!a.default) || a.name.localeCompare(b.name));
}

/** 挑聲音：使用者指定的 → 同腔調最好的 → 同語言的 → null（交給系統預設） */
export function pickVoice(voices, locale, uri) {
  if (uri) { const v = voices.find(x => x.voiceURI === uri); if (v) return v; }
  const exact = voicesFor(voices, locale);
  if (exact.length) return exact[0];
  const lang = normLocale(locale).split('-')[0];
  return voices.filter(v => normLocale(v.lang).split('-')[0] === lang || (lang === 'zh' && /^cmn|^yue/i.test(v.lang)))
    .sort((a, b) => voiceQuality(b) - voiceQuality(a))[0] || null;
}
