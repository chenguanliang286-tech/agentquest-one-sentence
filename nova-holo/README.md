# NOVA 星闪卡坊 · 全息拆包台

一个纯静态的网页抽卡页：撕开卡包、翻牌、收集 12 张全息卡。不依赖任何框架，也不需要 `npm install`。

## 玩法

- **抽卡**（首页）：撕开卡包，翻 5 张卡。每开一包有机会掉落孵化蛋，5 包必掉。
- **展馆**：两种看卡方式，点「换个样子」在「弧形画廊」和「聚光一排」之间平滑形变切换；像轮盘一样甩动：甩得越快滑得越远，自己减速停在某张卡上。轻点任意卡片进入检视：卡片放大、其余变暗；在卡上拖动会有限度地倾斜（翻不到背面），高光随角度扫过；再点一下卡片翻到背面看资料；点空白处返回。显示每张卡的数量和合成进度。同名卡攒够数量（普通 3、稀有 5、闪耀 5、传说 8、秘藏 10）再加 1 枚孵化蛋，就能合成一只 Q 版角色。底部的「体验礼包」是预览用的，会送蛋和卡。
- **家园**：2.5D 分层场景。小屋住 4 只，花园住 6 只。角色待在原地呼吸，点它可以摸摸、喂星糖、搬家。滚轮、双指或 +/− 缩放，拖动平移。点窗户，镜头会穿过窗户进入花园。

角色图目前是占位，换成自己的角色时只需改 `src/cards-config.js` 里的 `character.image`。

## 本地运行

```bash
node server.mjs        # 需要 Node.js 18+，默认端口 4180
# 或
python3 -m http.server 4180
```

然后打开 http://127.0.0.1:4180 。

## 迁移到其他网站

所有资源都用相对路径。把 `index.html`、`src/`、`assets/` 三项复制到任意静态站点的子目录即可，
例如 `https://你的网站/games/nova/`（访问时网址末尾保留 `/`）。

- 卡池、概率、卡包文字：`src/cards-config.js`
- 合成数量、掉蛋概率、家园容量：`src/nova-store.js`
- 家园场景美术（SVG）：`src/nova-art.js`；相机与互动：`src/nova-home.js`
- 展馆两种布局、形变动画、惯性滑动与检视翻面：`src/nova-hall.js`
- 品牌字标和舞台背景：`assets/brand/`（NOVA 自有素材）
- 页面标题：`index.html`

## 来源与许可

基于 [Lone3m-tech/prism-holo-pack](https://github.com/Lone3m-tech/prism-holo-pack)（MIT License，© 2026 SimpleMkt）改造。
按原项目的品牌声明，原 SimpleMkt 字标和舞台背景已替换为 NOVA 自有素材。原 MIT 许可证全文见 `LICENSE`。

展馆的弧形与聚光两种排列，几何参数改编自「夏夏的AI灵感」第 23 期开源组件《弧形焦点画廊》《聚光人像轮播》（MIT License，© 2026 夏夏的AI灵感，许可全文见 `licenses/xiaxia-card-ui-MIT.txt`）。
字体 `assets/fonts/Outfit-Bold.ttf` 采用 SIL Open Font License 1.1，许可全文见 `assets/fonts/Outfit-OFL.txt`。
