(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EasyShopItems = factory();
})(typeof window === 'object' ? window : this, () => {
  'use strict';
  return [
    { label: '日印', items: [
      ['day-refine', '高级精炼符'], ['day-charm', '符咒材料包'], ['day-luck', '试试手气包'],
      ['day-seal-fragment', '封印碎片'], ['day-trial-reagent', '高级试验剂'],
    ] },
    { label: '月印', items: [
      ['moon-potion', '修行药水'], ['moon-scroll', '秘卷残页'], ['moon-mantra', '真言合剂'], ['moon-voucher', '修炼券'],
      ['moon-myoboku-gift', '妙木山的馈赠'], ['moon-myoboku-insight', '妙木山的领悟'],
      ['moon-myoboku-experience', '妙木山的历练'], ['moon-myoboku-harvest', '妙木山的收获'],
      ['moon-myoboku-training', '妙木山的训练'], ['moon-myoboku-orb', '妙木山的灵珠'],
    ] },
    { label: '签到', items: [['sign-refine', '高级精炼符'], ['sign-grilled-meat', '烤肉']] },
    { label: '神秘商店', items: [['mystery-protect', '保护药剂包']] },
  ];
});
