# 星链智盒 Studio — 本地管理后台与 APK 工程一键导出系统

## 一、如何把本管理系统部署到自己电脑长期使用（小白 3 步）

1. 去官网安装免费软件 **Node.js (LTS 长期支持版)**：https://nodejs.org/
2. 将本项目源码下载并解压到电脑桌面（例如 `D:\XingLianStudio`）。
3. 在该文件夹地址栏输入 `cmd` 回车打开黑色命令行窗口，依次输入：
   ```bash
   npm install --legacy-peer-deps
   npm run dev
   ```
   然后浏览器打开终端里显示的 `http://localhost:3000` 即可离线长期使用！

## 二、如何修改 APP 内容并一键生成 APK

1. 在管理后台改好 4 大分类网站、封面图、教程长图、客服联系方式和二维码。
2. 点击右上角 **「一键导出工程包」**（或进入「一键打包导出」页面），下载 `.zip` 完整工程包。
3. 解压 `.zip` 到英文路径文件夹 → 打开 **Android Studio** 选择该文件夹 → 顶部菜单点 **Build → Generate Signed App Bundle / APK → APK** 即可直接生成成品 `app-release.apk`。
