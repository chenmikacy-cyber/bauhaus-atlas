/* 由 scan_models.py 自动生成，请勿手改。
   重新生成：python scan_models.py */
window.MODEL_MAP = {
  "A001": "models/A001_dessau_building.glb",   /* 包豪斯德绍校舍 */
  "B05": "models/A001_dessau_building.glb",   /* 德绍包豪斯校舍 */
  "A004": "models/A004_masters_houses.glb",  /* 德绍大师住宅群（SKP 转换，已去 Google Earth 底图） */
  "A005": "models/A005_barcelona_pavilion.glb",  /* 巴塞罗那德国馆（SKP 转换，已去航拍底图） */
  "A006": "models/A006_tugendhat_house.glb",  /* 图根哈特住宅（SKP 转换，已去地形/植被） */
  "B20": "models/A006_tugendhat_house.glb",  /* 图根哈特住宅（地点页） */
  "F003": "models/F003_b35_chair.glb",  /* B35 躺椅（SKP 转换，已去地面板/离群线框） */
  "F011": "models/F011_mr20_chair.glb",  /* MR20 悬臂椅（SKP 转换） */
  "F016": "models/F016_tugendhat_chair.glb",  /* 图根哈特椅 / MR70（GLB 原生材质） */
  "F018": "models/F018_brno_chair.glb",  /* 布尔诺椅（SKP 转换，已去重） */
  "L001": "models/L001_table_lamp.glb",  /* 瓦根菲尔德台灯（SKP 转换） */
  "M001": "models/M001_teapot.glb",  /* 布兰特茶壶（材质已修） */
  "F005": "models/F005_cesca_chair.glb",  /* 塞斯卡椅（SKP 转换） */
  "G015": "models/G015_chess_set.glb",  /* 包豪斯棋具 */
  "F001": "models/F001_wassily_chair.glb",   /* 瓦西里椅 / B3扶手椅 */
  "F002": "models/F002_barcelona_chair.glb",   /* 巴塞罗那椅 */
  "F017": "models/F017_mr10_chair.glb",   /* MR10 悬臂椅（魏森霍夫椅） */
  "G011": "models/G011_composition8.glb",   /* 《构成第八号》 */
  "M007": "models/M007_milk_jug.glb",   /* 奶壶 */
  "M008": "models/M008_sugar_bowl.glb",   /* 糖罐 */
  "O006": "models/O006_baby_cradle.glb",  /* 婴儿摇篮 */
  /* 绘画/平面作品：真实图片做成带画框厚度的 3D 展板，可旋转查看 */
  "G001": "models/G001_stencil_lettering.glb",  /* 包豪斯模板字体系统 */
  "G002": "models/G002_exhibition_poster.glb",  /* 包豪斯展览海报（1923 魏玛） */
  "G003": "models/G003_orange.glb",  /* 橙色 */
  "G006": "models/G006_telephone_picture.glb",  /* 电话图画 EM 1 */
  "G008": "models/G008_universal_schrift.glb",  /* 通用字体 */
  "G009": "models/G009_gelb_rot_blau.glb",  /* 黄·红·蓝 */
  "G010": "models/G010_senecio.glb",  /* Senecio 老人头像 */
  "G012": "models/G012_bird_machine.glb",  /* 鸣叫的机器 */
  "G013": "models/G013_bauhaus_scene.glb",  /* 包豪斯场景（戴面具的图德） */
  "G014": "models/G014_cathedral.glb",  /* 大教堂木刻 */
  "G017": "models/G017_stairwell.glb",  /* 包豪斯楼梯间 */
  "G018": "models/G018_circles.glb",  /* 几个圆 */
  "G019": "models/G019_colour_sphere.glb",  /* 色彩球与色彩星 */
  "T002": "models/T002_room_divider.glb",  /* 悬挂式空间隔断 */
  "T003": "models/T003_smyrna_rug.glb",  /* 斯米尔纳地毯设计 */
  "T005": "models/T005_black_white_gray.glb",  /* 挂毯 黑-白-灰 */
  "T006": "models/T006_jacquard.glb",  /* 提花织物设计稿 */
  "T007": "models/T007_wall_hanging.glb",  /* 墙挂 Wall Hanging */
  "T008": "models/T008_red_green.glb",  /* 挂毯 红绿 */
  "G016": "models/G016_photogram.glb",  /* 物影照片 */
  "F009": "models/F009_tea_cart.glb",  /* B54 茶车（blend 转换，已去摄影棚） */
  "F010": "models/F010_barcelona_table.glb",  /* 巴塞罗那桌（已去展台与多余木桌） */
  "F015": "models/F015_nesting_tables.glb",  /* 嵌套桌（四件套） */
  "F019": "models/F019_mr_chaise.glb",  /* MR 躺椅（SKP 转换，实例化后合并） */
  "LT01": "models/LT01_lotte.glb",  /* 洛特·贝格（角色三维模型） */
  "LOTTE": "models/LT01_lotte.glb"  /* 洛特别名 */
};

/* 详情页默认机位（theta 绕Y轴弧度, phi 从+Y量起）。不配则用 viewer 默认。
   与 tools/thumbs.js 的 VIEW 保持一致，让详情页和封面图看到同一面。 */
window.MODEL_VIEW = {
  "F002": [5.26, 1.30],
  "G011": [0.62, 1.34],
  "O006": [0.85, 1.30],
  "A004": [0.50, 1.15],
  "A005": [0.55, 1.12],
  "F005": [2.40, 1.30],
  "G015": [0.60, 1.20],
  "A006": [2.40, 1.25],
  "B20": [2.40, 1.25],
  "F003": [0.90, 1.20],
  "F011": [0.70, 1.25],
  "F018": [0.80, 1.25],
  "F016": [0.75, 1.25],
  "L001": [0.60, 1.30],
  "M001": [0.65, 1.15],
  "F009": [0.70, 1.28],
  "F010": [0.72, 1.22],
  "F015": [0.80, 1.18],
  "F019": [1.15, 1.30]
};
