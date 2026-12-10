export default {
  id: 'fictional-demo',
  title: '架空の採点練習',
  subject: '物理',
  year: 2026,
  type: '共通テスト過去問',
  demo: true,
  questions: [
    { number:'1', unit:'力学', type:'single', ordered:true, max:4, patterns:[{values:['2'],points:4}] },
    { number:'2', unit:'波動', type:'multiple', ordered:false, max:6, patterns:[{values:['1','3'],points:6},{values:['1'],points:2}] },
    { number:'3', unit:'電磁気', type:'numeric', ordered:true, max:5, patterns:[{values:['0.5'],points:5}] },
  ],
};
