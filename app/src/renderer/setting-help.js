'use strict';
(function () {
  const descriptions = {
    speedMode: ['变速设置', '默认按标签页单独控制。倍率菜单和空格切换只调整当前标签，新标签默认 1 倍。选择统一控制后，倍率调整会应用到全部游戏标签。切换控制方式时，所有标签先还原为 1 倍，所选方式会保存。'],
    followSystem: ['主题跟随系统', '默认开启。系统使用深色模式时切换暗色，系统使用浅色模式时切换浅色。开启后不能手动选择主题；关闭后可自行选择。'],
    theme: ['外观模式', '提供浅色（白）、暗色和黑金三种外观。黑金为纯黑底色，线条为暗金色。先关闭“主题跟随系统”才能手动选择，立即应用于首页和游戏工具栏。'],
    confirmGameClose: ['关闭游戏前确认', '默认关闭。开启后，关闭游戏标签、关闭游戏窗口或退出启动器前会先询问。只在有游戏页面时提示，修改立即生效。'],
    rememberOfficialLogin: ['默认记住官方登录', '共用电脑请保持关闭。开启后会跳过登录方式选择，确认角色后在本机保留登录状态。官方仍可能要求扫码。关闭此选项不会清除已有登录。可在账号卡上点「忘记登录」，手动保存的密码会保留。'],
    startupAccount: ['默认启动账号', '选一张带区服的账号卡，点击首页「火影忍者 Online」就会打开它。已打开时会切回原标签。只启动软件不会登录，扫码和旧版登录验证仍需本人完成。选「每次手动选择」即可取消。'],
    gameEntry: ['游戏入口', '选择 QQ 游戏或游戏官网入口。新建标签和从账号卡片进入都使用当前设置。'],
    batchInterval: ['批量启动间隔','分组和一键启动按顺序开标签，下次批量启动生效。手动单开不受影响。'],
    batchLimit: ['同时加载上限','批量调度在入口加载数达到上限时等待，超过 30 秒提示暂停。等待选择登录方式不占名额。手动选择登录方式、单开和刷新不受此限制。'],
    foregroundAudioOnly: ['仅前台标签发声', '默认只播放每个窗口当前标签的声音。关闭后后台标签也会发声。静音和最小化始终优先。'],
    tabDisplayMode: ['标签栏位置', '在顶栏和侧栏间切换，立即同步到游戏窗口，不重新加载游戏。'],
    flashChoice: ['Flash 内核', '默认使用内置 32，可在这里切换为内置 34。修改后需要重启软件。'],
    flashRenderMode: ['Flash 渲染模式', '默认跟随游戏网页，沿用网页提供的 Flash 渲染参数。选择 GPU 会请求 Flash 使用 GPU 渲染路径，实际效果取决于 Flash 内核、显卡和游戏内容。关闭所有游戏标签后可修改，下次打开游戏时生效。'],
    gameFrameRate: ['游戏帧率（实验）', '默认使用原版帧率。关闭所有游戏标签后可选择 60 FPS，下次打开游戏时生效。稳定直线跑图时，角色和镜头会一起补帧。战斗中，支持补间的分层动作会显示中间姿势。移动、命中和战斗任务仍按原来的节奏运行。实际帧率取决于设备和场景。'],
    flashQuality: ['游戏画质', '默认低。每次打开或刷新游戏，Flash 就绪后设置一次并停止检查。之后用游戏右键菜单改画质会保留你的选择。在这里修改画质会对当前影片应用一次，并保存为下次加载的画质。'],
    renderWidth: ['渲染分辨率', '选择「默认」时，游戏根据窗口自行布局。也可选择 1920×1080 或 1600×900 作为逻辑分辨率上限。修改后立即生效。'],
    gameRenderDensity: ['游戏渲染密度', '默认不锁定。默认分辨率跟随系统缩放，固定分辨率会按画面放大比例调整密度。也可选择锁定为 1×，或输入大于等于 0.4 且小于 1 的自定义倍率。倍率越低，渲染的像素越少，画面也可能越模糊。设置对所有游戏标签立即生效。'],
    reduceStreetEffects: ['减弱站街特效', '普通地图中，将其他玩家动态称号静止，跳过大型待机特效。保留自己和队友。关闭所有游戏标签后可修改。'],
    isolateMapPlayers: ['屏蔽其他玩家', '开启后，点游戏工具栏的眼睛图标即可隐藏或显示其他玩家。所有角色共用这个选择，下次启动会沿用。只在普通世界地图生效，队友和 NPC 仍会显示。\n\n修改此开关前请关闭所有游戏标签。使用眼睛图标无需退出。'],
    skillTooltipScroll: ['技能说明滚动', '默认开启。忍者的技能附加说明超出画面时，悬停在「查看技能」上，用滚轮上下阅读。关闭后恢复原来的显示，修改即时生效。'],
    recordWeeklyPower: ['自动记录每周最高战力（实验）', '默认关闭。直接读取前台已登录角色的战力，战斗期间暂停。无需开启「战力变动详情」，不受画面缩放影响。按北京时间周一零点换周，账号卡保留本周和上周的最高值。点击战力可清除记录。'],
    recordCurrencyChanges: ['铜币/点券变化日报', '默认关闭。每 3 秒检查一次非战斗状态下的前台角色余额，切回前台时立即检查。首次读取建立基准，之后仅在余额变化时按 QQ、区服和日期记在本机。日报记账后自动更新，点「刷新」可立即检查当前角色今天的余额。采样间的变动会合并，切回角色时的差额计入恢复采样当天。'],
    combatChangeDetails: ['战力变动详情', '默认开启。在游戏左上角「变强」旁显示战力变动详情按钮，点击查看游戏记录和本次上线的战力增幅。刷新游戏会重置本次累计。开关即时生效。'],
    battleStatusDisplay: ['不良状态显示', '默认开启。战斗中点击单位可查看状态、叠层和说明。可在「数据管理」导入更多状态名称。关闭后，游戏下次加载战斗模块时会跳过面板及状态说明资源。关闭所有游戏标签后可修改，下次打开游戏时生效。'],
    assistLevels: ['忍者培养、协助与秘卷', '在忍者培养页可按收集属性修行。协助卡片显示等级和节点进度，突破属性页显示突破等级和先攻加成。\n\n秘卷卡片标注除先攻外的进阶属性。点「总属性加成」查看已解锁秘卷的进阶和残篇加成。\n\n关闭所有游戏标签后可修改，下次打开游戏时生效。'],
    fashionFilters: ['时装筛选', '默认开启。在时装的合成、强化、幻化页面添加标签和加成属性筛选，可与名称搜索叠加使用。关闭所有游戏标签后可修改，下次打开游戏时生效。'],
    autoEightGates: ['八门遁甲自动修炼', '在八门页面显示练到黄、练到红选项。自动修炼会消耗铜币，并按包裹情况出售、合成。达到目标或关闭面板时停止。关闭所有游戏标签后可修改，下次打开游戏时生效。'],
    carnivalThreshold: ['五折券提醒阈值', '留空关闭。输入 2 至 4 之间的百分数，最多两位小数。例如填 3.2，单抽估算达到 3.2% 时会在游戏窗口提示。\n\n请停留在「幸运抽奖」页。每个标签每轮奖池最多提醒一次，下次奖池更新时按新设置判断。'],
    carnivalOdds: ['嘉年华概率', '默认关闭。关闭所有游戏标签后开启，下次进入「嘉年华 → 幸运抽奖」时显示五折券单抽估算、奖品档位及累计概率。\n\n估算假设奖池不变、每抽独立。平均抽数不保证中奖。遇到未知奖品会显示 ? 并暂停估算，抽奖和刷新都由你操作。'],
    autoDamo: ['一键达摩', '打开达摩挑战或元旦祭达摩活动，建议使用 1 倍速。\n\n手动点击一次「开始游戏」。自动敲击期间请勿点击鼠标，等游戏结算。确认自动敲击已停止后可手动接管。\n\n关闭所有游戏标签后可修改，下次打开游戏时生效。'],
    weaponTrainingAssist: ['忍具特训辅助', '默认开启。「忍具特训」活动开放且有剩余次数时，点「一键投掷」可自动完成当天剩余投掷。关闭所有游戏标签后可修改，下次打开游戏时生效。'],
    autoNinjaJigsaw: ['忍者拼图一键完成', '默认关闭。关闭所有游戏标签后开启。在「周末活动 → 忍者拼图」读完进度后，点一次「一键完成」。每档单独检查，已领的跳过，可领的直接领，只补没完成的拼图。进度未确认时会停止，请先核对游戏画面。'],
    missionCardsAssist: ['任务总动员辅助', '在「任务卡」页底部先打开「筛选逻辑」，勾选要保留的任务并保存。可单次领取，也可确认后连续领取并筛选，再点一次停止。已有的卡也会筛选，每删除一张消耗 5000 铜币，原版组件无每轮删除上限，备用社区组件每次确认最多删 50 张，请先核对赠卡和余额。全部赠送需单独选择好友并确认。\n\n关闭所有游戏标签后可修改，下次打开游戏时生效。'],
    operationRecording: ['鼠标记忆', '默认开启。开启后在游戏工具栏的刷新按钮左侧显示入口。录制当前标签的鼠标操作，切走时暂停。脚本可以在不同标签使用，回放绑定启动它的标签。关闭后停止所有录制和回放。'],
    wednesdayCdnPreview: ['周三更新前瞻', '默认开启。仅在北京时间每周三自动探测腾讯公开静态 CDN，提前对比下周活动档期、新海报/加载图、新忍者档案与技能、技能词条及限时道具变动；周四至周二零自动网络请求。周三捕获新版本或登录后存在未读前瞻时会提示一次，不接触账号会话。也可随时在首页底栏「更新前瞻」或游戏窗口「更多 → 周三更新前瞻」中手动检测查看。'],
    meowQuizAssist: ['喵问答辅助', '默认开启。修改总开关前请关闭全部游戏标签，下次加载时生效。手动报名并进入场地后，可随时在游戏窗口的更多菜单中启动或停止喵问答。'],
    mailAssist: ['邮箱辅助', '默认开启。打开附件仓库的「筛选领取」，勾选「跳过日印」「跳过月印」中的一项或两项，核对封数后点「确认领取」。含所选印记或无法识别的附件会连同整封邮件一起保留。游戏原有的「提取全部」不过滤。关闭所有游戏标签后可修改，下次打开游戏时生效。'],
    dailyTasks: ['自动日常', '开启后，在游戏工具栏点「自动日常」，通过「选择任务」添加日常，点「开始运行」执行。关闭后会停止所有标签的日常队列，已开始的战斗不会强制退出。\n\n限时活动按角色单独保存。切换标签后仍在原角色执行。请用「停止」结束活动。「仅点运行」在开始时检查一次。「到点自动」还会按时检查，优先于日常和托管。设置自动保存。'],
    fragmentDetails: ['碎片明细', '礼包里的忍者名称为蓝色表示已招募，白色表示尚未招募。黄色数字表示当前星级，绿色数字表示已有碎片数和升星或招募所需数量。五星忍者只显示已有数量。\n\n时装说明会显示拥有状态和合成进度。忍者和通灵兽碎片的说明也会显示收集进度。数据未就绪时保留游戏原说明。'],
    autoOnlineGifts: ['自动领取在线礼包', '默认关闭。游戏确认在线满 60 分钟后，自动领取尚未领取的 10、30 和 60 分钟礼包，无需打开福利大厅。关闭后停止后续领取。'],
    autoFestivalGifts: ['自动领取节日礼包', '默认开启。每次登录角色成功 5 秒后，检查一次节日使者的节日和忍者生日礼包，自动领取可领取的礼包。检查结束后停止。关闭可停止待执行的检查和后续领取。'],
    autoMerchantPotions: ['商人体力药水自动购买', '默认关闭。开启后，还要在黑市面板为当前角色勾选自动购买。购买会消耗点券，余额不足时跳过。\n\n已勾选的角色进入游戏 3 秒后检查一次黑市和行脚商人，之后按各自的自然刷新时间检查。可在黑市面板取消勾选。购买记录保存在 data 下的「黑市行脚自动购买记录」文件夹。\n\n关闭所有游戏标签后可修改，下次打开游戏时生效。'],
    shopAutoPurchase: ['杂货屋自动购买', '开启后，在杂货屋点「配置」，为当前角色选择商品和数量。点「保存」只保存配置。\n\n点「一键购买」或「保存并购买」才会下单。关闭开关会隐藏入口并停止后续购买，已提交的订单由游戏处理。'],
    recordPotionGains: ['记录体力药水', '默认关闭。开启后，铜币下方显示背包药水可恢复的总体力，新增的药水按 QQ 号和区服记入 data 里的体力药水日志文件夹。开关立即生效。关闭后隐藏显示并停止记录。'],
    minimalBattle: ['极简模式（实验）', '所有标签暂用低画质、原版帧率，优先用本地短片替代新请求的奥义 FLV，可能短暂闪黑。保留战斗技能特效。关闭后恢复原设置。已缓存的资源可能需要刷新游戏。遇到战斗停顿请关闭后刷新。'],
    h264Cache: ['奥义视频优化', '已收录的奥义使用本地 H.264 视频，所有账号共享；未收录、版本不匹配或文件不可用时使用原片。开关对后续播放请求生效，不打断当前影片。'],
    forceGpu: ['强制启用 GPU', '一般情况下推荐开启，以便使用显卡处理支持加速的渲染任务。若遇到显卡驱动兼容问题，可尝试关闭。修改后需要重启软件；开启不保证所有 Flash 视频都会硬件解码。'],
    softwareRender: ['软件渲染（兼容模式）', '一般情况下应保持关闭。只在黑屏、显示异常或显卡兼容问题时尝试开启，可能增加 CPU 负担；开启时软件渲染优先。修改后需要重启软件。'],
    speedToggleRate: ['切换倍率', '默认 10，可设置 0.5～20 之间的数值，支持小数。倍速切换键在 1 倍与此倍率之间切换；当前为其他倍率时先回到 1 倍。'],
    local: ['本地数据', '账号、设置、登录状态、视频缓存和日志保存在安装目录的 data 文件夹。自动备份只包含账号卡和分组。要完整备份，请退出启动器和托盘，在本机备份整个安装目录。\n\n清理前请关闭所有游戏窗口。「清网页缓存」保留登录状态。「删旧临时分区」会删除旧临时标签的 Cookie 和网页数据，保留角色卡登录状态。两项操作都保留日常配置和奥义视频。'],
    shortcuts: ['快捷键设置', '点击按键框后按下新的组合键，自动保存并即时生效；× 可停用。重复组合会被拒绝。除老板键外，快捷键仅在本软件的游戏窗口内生效。老板键注册为系统全局快捷键，以便隐藏窗口后仍可恢复。']
  };
  const extra = {
    'boss-key': '默认 Ctrl+Alt+H，全局隐藏本软件当前显示的首页和游戏窗口，再按恢复。不会退出游戏或清除会话。可以改键或清除停用；组合被其他程序占用时会拒绝保存。只有老板键会注册为系统全局快捷键。',
    'toggle-speed': '默认空格，在 1 倍与这一行选择的倍率之间切换。',
    escape: '先关闭本软件的弹层、菜单和侧栏；全部关闭后，将真正的 Esc 转发给游戏关闭内部窗口。',
    'toggle-tabs': '打开或关闭标签侧栏，不改变已保存的顶栏/侧栏布局。',
    'refresh': 'QQ 游戏大厅已确认角色时优先刷新游戏内页。重新登录时请在原标签完成角色确认，确认前关闭可能清除该角色的登录状态。',
    'refresh-alternate': '刷新当前标签的第二个快捷键，与刷新动作相同。'
  };
  let queue = Promise.resolve();
  function show(options) {
    const task = () => new Promise(resolve => {
      const dialog = document.getElementById('settingsDialog');
      document.getElementById('dialogTitle').textContent = options.title;
      document.getElementById('dialogMessage').textContent = options.message;
      document.getElementById('dialogCancel').hidden = !options.confirm;
      document.getElementById('dialogAccept').textContent = options.accept || (options.confirm ? '继续' : '知道了');
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'accept'), { once: true });
      dialog.returnValue = ''; dialog.showModal();
    });
    queue = queue.catch(() => {}).then(task); return queue;
  }
  function info(key, title) {
    const description = descriptions[key];
    const fallback = (extra[key] || title || '执行此操作。') + '\n\n' + descriptions.shortcuts[1];
    return show({ title: description ? description[0] : title, message: description ? description[1] : fallback });
  }
  function button(key, title) {
    const element = document.createElement('button'); element.type = 'button'; element.className = 'info-button'; element.textContent = '说明';
    element.setAttribute('aria-label', (title || descriptions[key] && descriptions[key][0] || '') + '说明');
    element.onclick = event => { event.preventDefault(); event.stopPropagation(); info(key, title); }; return element;
  }
  function searchText(key) {
    return descriptions[key] ? descriptions[key].join(' ') : extra[key] || '';
  }
  window.EasyHelp = { show, info, button, searchText };
  document.addEventListener('DOMContentLoaded', () => {
    const dialog = document.getElementById('settingsDialog');
    document.getElementById('dialogAccept').onclick = () => dialog.close('accept');
    document.getElementById('dialogCancel').onclick = () => dialog.close('cancel');
    document.getElementById('dialogClose').onclick = () => dialog.close('cancel');
    dialog.addEventListener('click', event => { if (event.target === dialog) { const r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close('cancel'); } });
    for (const [key] of Object.entries(descriptions)) {
      const input = document.getElementById(key); if (!input || key === 'speedToggleRate') continue;
      const label = input.closest('label'); if (!label) continue;
      const controls = document.createElement('span'); controls.className = 'setting-controls';
      // The help button is inserted before the input. Keep the caption bound to its control.
      label.htmlFor = input.id;
      controls.append(button(key), input);
      if (key === 'speedToggleRate') {
        controls.classList.add('shortcut-control');
        const spacer = document.createElement('span'); spacer.className = 'shortcut-clear-spacer'; spacer.setAttribute('aria-hidden', 'true'); controls.append(spacer);
      }
      label.append(controls);
    }
    document.getElementById('localInfo').append(button('local'));
  });
})();
