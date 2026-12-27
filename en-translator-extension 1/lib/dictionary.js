/* Offline English -> Chinese dictionary and rule-based fallback translator. */
(function (root) {
  'use strict';

  const PHRASES = {
    'welcome to workbuddy': '欢迎使用 WorkBuddy',
    'translate english web pages into chinese instantly': '即时将英文网页翻译成中文',
    'a fast and private browser extension for everyday reading': '一款快速且注重隐私的日常阅读浏览器扩展',
    'get started': '立即开始',
    'learn more': '了解更多',
    'read more': '阅读更多',
    'click to learn more': '点击了解更多',
    'enter your email': '请输入您的电子邮箱',
    'product preview': '产品预览',
    'home': '首页',
    'documentation': '文档',
    'pricing': '价格方案',
    'contact': '联系我们',
    'contact us': '联系我们',
    'about': '关于',
    'about us': '关于我们',
    'blog': '博客',
    'support': '支持',
    'help': '帮助',
    'search': '搜索',
    'settings': '设置',
    'sign in': '登录',
    'sign up': '注册',
    'log in': '登录',
    'log out': '退出登录',
    'submit': '提交',
    'cancel': '取消',
    'save': '保存',
    'close': '关闭',
    'open': '打开',
    'delete': '删除',
    'edit': '编辑',
    'next': '下一步',
    'previous': '上一步',
    'back': '返回',
    'continue': '继续',
    'confirm': '确认',
    'retry': '重试',
    'download': '下载',
    'upload': '上传',
    'share': '分享',
    'copy': '复制',
    'translate': '翻译',
    'restore': '恢复原文',
    'translate page': '翻译此页',
    'restore original': '恢复原文',
    'translation complete': '翻译完成',
    'no english text found': '未找到英文文本',
    'all rights reserved': '保留所有权利',
    'terms of service': '服务条款',
    'privacy policy': '隐私政策',
    'fast and accurate': '快速且准确',
    'easy to use': '易于使用',
    'free to use': '免费使用',
    'no account required': '无需注册账号',
    'works offline': '支持离线使用',
    'how it works': '工作原理',
    'features': '功能特性',
    'overview': '概览',
    'introduction': '介绍',
    'quick start': '快速开始',
    'user guide': '用户指南',
    'frequently asked questions': '常见问题',
    'welcome': '欢迎',
    'hello world': '你好，世界',
    'good morning': '早上好',
    'thank you': '谢谢',
    'thank you very much': '非常感谢',
    'please wait': '请稍候',
    'loading': '加载中',
    'page not found': '未找到页面',
    'access denied': '访问被拒绝',
    'something went wrong': '出现了一些问题',
    'your browser is up to date': '您的浏览器已是最新版本'
  };

  const WORDS = {
    'a': '一个', 'an': '一个', 'the': '', 'and': '和', 'or': '或', 'but': '但是',
    'of': '的', 'to': '到', 'in': '在', 'on': '在', 'at': '在', 'for': '为', 'with': '使用',
    'from': '从', 'by': '通过', 'as': '作为', 'is': '是', 'are': '是', 'am': '是',
    'was': '是', 'were': '是', 'be': '是', 'been': '是', 'being': '是', 'have': '有',
    'has': '有', 'had': '有', 'do': '做', 'does': '做', 'did': '做', 'will': '将',
    'would': '将', 'can': '可以', 'could': '可以', 'should': '应该', 'may': '可能',
    'might': '可能', 'must': '必须', 'not': '不', 'no': '没有', 'yes': '是',
    'this': '这个', 'that': '那个', 'these': '这些', 'those': '那些', 'it': '它',
    'its': '它的', 'they': '他们', 'their': '他们的', 'them': '他们', 'we': '我们',
    'our': '我们的', 'us': '我们', 'you': '你', 'your': '你的', 'yours': '你的',
    'i': '我', 'my': '我的', 'me': '我', 'he': '他', 'his': '他的', 'she': '她',
    'her': '她的', 'who': '谁', 'what': '什么', 'where': '哪里', 'when': '何时',
    'why': '为什么', 'how': '如何', 'which': '哪个', 'all': '所有', 'any': '任何',
    'some': '一些', 'every': '每个', 'each': '每个', 'more': '更多', 'most': '最多',
    'less': '更少', 'very': '非常', 'too': '太', 'also': '也', 'just': '仅仅',
    'only': '只', 'now': '现在', 'here': '这里', 'there': '那里', 'then': '然后',
    'than': '比', 'into': '进入', 'out': '出去', 'up': '向上', 'down': '向下',
    'over': '超过', 'under': '在下面', 'about': '关于', 'after': '之后', 'before': '之前',
    'between': '在之间', 'during': '在期间', 'through': '通过', 'against': '反对',
    'page': '页面', 'web': '网页', 'website': '网站', 'browser': '浏览器',
    'extension': '扩展程序', 'plugin': '插件', 'translate': '翻译', 'translation': '翻译',
    'english': '英文', 'chinese': '中文', 'language': '语言', 'languages': '语言',
    'text': '文本', 'word': '单词', 'words': '单词', 'sentence': '句子',
    'content': '内容', 'article': '文章', 'document': '文档', 'file': '文件',
    'feature': '功能', 'features': '功能', 'function': '功能', 'tool': '工具',
    'tools': '工具', 'service': '服务', 'services': '服务', 'product': '产品',
    'products': '产品', 'account': '账号', 'user': '用户', 'users': '用户',
    'email': '电子邮箱', 'password': '密码', 'login': '登录', 'logout': '退出',
    'register': '注册', 'sign': '签名', 'search': '搜索', 'find': '查找',
    'filter': '筛选', 'sort': '排序', 'list': '列表', 'menu': '菜单',
    'button': '按钮', 'link': '链接', 'form': '表单', 'input': '输入框',
    'field': '字段', 'name': '名称', 'title': '标题', 'header': '页眉',
    'footer': '页脚', 'section': '区域', 'block': '区块', 'image': '图片',
    'photo': '照片', 'video': '视频', 'icon': '图标', 'preview': '预览',
    'home': '首页', 'start': '开始', 'started': '开始', 'stop': '停止',
    'open': '打开', 'close': '关闭', 'save': '保存', 'saved': '已保存',
    'delete': '删除', 'remove': '移除', 'edit': '编辑', 'update': '更新',
    'create': '创建', 'new': '新建', 'add': '添加', 'copy': '复制',
    'paste': '粘贴', 'download': '下载', 'upload': '上传', 'share': '分享',
    'send': '发送', 'receive': '接收', 'submit': '提交', 'cancel': '取消',
    'confirm': '确认', 'check': '检查', 'verify': '验证', 'test': '测试',
    'settings': '设置', 'option': '选项', 'options': '选项', 'config': '配置',
    'language': '语言', 'auto': '自动', 'manual': '手动', 'online': '在线',
    'offline': '离线', 'fast': '快速', 'quick': '快捷', 'easy': '简单',
    'simple': '简单', 'private': '私密', 'secure': '安全', 'safe': '安全',
    'free': '免费', 'paid': '付费', 'price': '价格', 'pricing': '价格方案',
    'plan': '套餐', 'plans': '套餐', 'help': '帮助', 'guide': '指南',
    'docs': '文档', 'documentation': '文档', 'support': '支持', 'contact': '联系',
    'about': '关于', 'blog': '博客', 'news': '新闻', 'info': '信息',
    'information': '信息', 'details': '详情', 'more': '更多', 'back': '返回',
    'next': '下一个', 'previous': '上一个', 'first': '第一', 'last': '最后',
    'read': '阅读', 'write': '编写', 'learn': '学习', 'know': '了解',
    'see': '查看', 'view': '查看', 'show': '显示', 'hide': '隐藏',
    'click': '点击', 'select': '选择', 'choose': '选择', 'enter': '输入',
    'type': '输入', 'press': '按下', 'drag': '拖动', 'drop': '放下',
    'welcome': '欢迎', 'hello': '你好', 'thanks': '谢谢', 'thank': '谢谢',
    'please': '请', 'sorry': '抱歉', 'yes': '是', 'no': '否',
    'ready': '就绪', 'loading': '加载中', 'success': '成功', 'error': '错误',
    'failed': '失败', 'warning': '警告', 'done': '完成', 'complete': '完成',
    'instantly': '即时', 'immediately': '立即', 'automatically': '自动',
    'everyday': '日常', 'reading': '阅读', 'original': '原文', 'source': '来源',
    'target': '目标', 'result': '结果', 'results': '结果', 'status': '状态',
    'cache': '缓存', 'history': '历史', 'data': '数据', 'privacy': '隐私',
    'policy': '政策', 'terms': '条款', 'rights': '权利', 'reserved': '保留',
    'development': '开发', 'developer': '开发者', 'code': '代码', 'app': '应用',
    'application': '应用程序', 'system': '系统', 'network': '网络',
    'internet': '互联网', 'server': '服务器', 'client': '客户端',
    'local': '本地', 'global': '全球', 'world': '世界', 'time': '时间',
    'date': '日期', 'day': '天', 'days': '天', 'year': '年', 'years': '年',
    'version': '版本', 'update': '更新', 'latest': '最新', 'newest': '最新'
  };

  function normalize(text) {
    return String(text || '').trim().replace(/\s+/g, ' ').toLowerCase();
  }

  function matchCase(source, translated) {
    if (!source || !translated) return translated;
    if (source === source.toUpperCase() && source.length > 1) return translated.toUpperCase();
    if (source[0] === source[0].toUpperCase() && source[0] !== source[0].toLowerCase()) {
      return translated[0].toUpperCase() + translated.slice(1);
    }
    return translated;
  }

  function translateWord(word) {
    const lower = word.toLowerCase();
    if (WORDS[lower] !== undefined) return WORDS[lower];
    // Light inflection fallback: plural / past / progressive
    const rules = [
      [/ies$/, 'y'], [/es$/, ''], [/s$/, ''],
      [/ied$/, 'y'], [/ed$/, ''], [/ing$/, ''], [/ing$/, 'e']
    ];
    for (const [suffix, replacement] of rules) {
      if (lower.length > 4 && suffix.test(lower)) {
        const stem = lower.replace(suffix, replacement);
        if (WORDS[stem] !== undefined) return WORDS[stem];
      }
    }
    return null;
  }

  function translateOffline(text) {
    const raw = String(text || '');
    const key = normalize(raw);
    if (!key) return { text: raw, provider: 'offline-dictionary', exact: false };

    if (PHRASES[key]) {
      return { text: matchCase(raw.trim(), PHRASES[key]), provider: 'offline-dictionary', exact: true };
    }

    const leading = raw.match(/^\s*/)[0];
    const trailing = raw.match(/\s*$/)[0];
    const body = raw.trim();
    const tokens = body.split(/(\s+|[^\p{L}\p{N}']+)/u);
    let knownCount = 0;
    let englishCount = 0;
    const out = [];

    for (const token of tokens) {
      if (!token) continue;
      if (/^\s+$/.test(token) || !/[a-zA-Z]/.test(token)) {
        out.push(token);
        continue;
      }
      // Preserve mixed alphanumeric identifiers (URLs, code-like tokens)
      if (/[0-9]/.test(token) || token.includes('_')) {
        out.push(token);
        continue;
      }
      englishCount++;
      const stripped = token.replace(/[^a-zA-Z']/g, '');
      const punctuation = token.slice(stripped.length);
      const leadingPunct = token.slice(0, token.length - stripped.length - punctuation.length);
      const hit = translateWord(stripped);
      if (hit !== null) {
        knownCount++;
        out.push(leadingPunct + (hit ? matchCase(stripped, hit) : '') + punctuation);
      } else {
        out.push(token);
      }
    }

    if (englishCount === 0 || knownCount / englishCount < 0.5) {
      return { text: raw, provider: 'offline-dictionary', exact: false, skipped: true };
    }
    // Join Chinese fragments without redundant spaces, keep spaces around untranslated Latin text
    let joined = out.join('');
    joined = joined.replace(/([\u4e00-\u9fff])\s+([\u4e00-\u9fff])/g, '$1$2');
    joined = joined.replace(/\s+([，。！？：；、])/g, '$1');
    return { text: leading + joined.trim() + trailing, provider: 'offline-wordbook', exact: false };
  }

  const api = { PHRASES, WORDS, translateOffline, normalize };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EnglishDictionary = api;
})(typeof window !== 'undefined' ? window : globalThis);
