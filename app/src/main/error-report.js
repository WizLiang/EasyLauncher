'use strict';

const labels = {
  load: '页面加载失败', plugin: 'Flash 退出', renderer: '页面进程退出',
  loginPrepare: '登录入口准备失败', loginRejected: '角色绑定未通过', loginTimeout: '角色确认超时',
  loadTimeout: '角色加载超时', loginCheck: '登录校验或保存失败', loginCleanup: '登录会话清理失败',
  daily: '日常任务失败', trust: '托管失败', ui: '界面操作失败'
};

function prepareReport(content) {
  // Only accept the main process's fixed-schema diagnostics snapshot.
  const snapshot = JSON.parse(content);
  const {version, platform, arch, electron, tabs, processWorkingSetsMiB, options, recentEvents} = snapshot;
  const title = '[Bug] EasyLauncher v' + version + ' · ' + (labels[recentEvents[recentEvents.length - 1]?.type] || '问题反馈');
  const actual = [
    '请在此补充实际表现，勿填写账号、密码或登录信息。',
    '',
    '### EasyLauncher 脱敏报告',
    'v' + version + ' / ' + platform + ' ' + arch + ' / Electron ' + (electron || 'unknown'),
    '标签数 ' + tabs + '，进程工作集合计 ' + (processWorkingSetsMiB == null ? '未知' : processWorkingSetsMiB + ' MiB'),
    '设置 ' + JSON.stringify(options),
    ...(snapshot.login ? ['本次迁移旧登录 ' + (snapshot.login.legacyMigration ? '是' : '否') +
      '，有标签待确认 ' + (snapshot.login.awaitingConfirmation ? '是' : '否') +
      '，有隔离登录状态 ' + (snapshot.login.heldLogin ? '是' : '否')] : []),
    ...require('./login-diagnostics').describeLogin(snapshot.login),
    '本次启动最近异常（从早到晚）',
    ...recentEvents.map(e => '- ' + (labels[e.type] || '未知事件') +
      (e.task ? ' / ' + e.task : '') + (e.code == null ? '' : ' / ' + e.code)),
    ...(recentEvents.length ? [] : ['未记录到支持的异常事件'])
  ].join('\n');
  const url = new URL('https://github.com/WizLiang/EasyLauncher/issues/new');
  for (const [key, value] of Object.entries({template:'bug_report.yml', title, version, actual})) {
    url.searchParams.set(key, value);
  }
  return {text:title + '\n\n' + actual, url:url.href};
}

async function shareReport({dialog, shell, clipboard, win, valid}, content) {
  const {text, url} = prepareReport(content);
  const {response} = await dialog.showMessageBox(win, {
    type:'info', title:'预览脱敏错误报告',
    message:'复制报告可自行转发。打开 GitHub 会将下方内容通过网址发送给 GitHub，可能保留在浏览器历史中。在网页提交后公开可见。',
    detail:text, buttons:['取消','复制报告','打开 GitHub'], defaultId:0, cancelId:0, noLink:true
  });
  if (!valid() || (response !== 1 && response !== 2)) return '';
  if (response === 1) {
    try {
      clipboard.writeText(text);
      return '已复制脱敏报告，请补充复现步骤后发给维护者。';
    } catch { /* Clipboard may be locked by another application. */ }
    return '复制失败，请重试或导出诊断信息。';
  }
  if (url.length > 2000) return '报告较长，请选择「复制报告」后手动粘贴。';
  try {
    const result = await shell.openExternal(url);
    if (result === false || (typeof result === 'string' && result)) return '无法打开 GitHub，请改用「复制报告」。';
    return '尚未提交。请在 GitHub 选择运行环境、补充复现步骤和实际表现后提交。网页打不开时可改用「复制报告」。';
  } catch {
    return '无法打开 GitHub，请改用「复制报告」。';
  }
}
module.exports = {prepareReport, shareReport};
