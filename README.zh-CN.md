[**简体中文**](README.zh-CN.md) | [English](README.md)

<img src="https://raw.githubusercontent.com/domferr/tilingshell/main/logo.png" align="right" width="76"/>

[![release](https://img.shields.io/badge/Release_v16-blue?style=for-the-badge)]([https://ko-fi.com/domferr](https://github.com/domferr/tilingshell/releases))
![](https://img.shields.io/github/license/domferr/tilingshell?style=for-the-badge)
![](https://img.shields.io/badge/GNOME-42--51-e04196?style=for-the-badge&logo=gnome&logoColor=white)
[![kofi](https://img.shields.io/badge/Donate_on_Ko--fi-purple?logo=ko-fi&style=for-the-badge)](https://ko-fi.com/domferr)
[![patreon](https://img.shields.io/badge/Patreon-F96854?style=for-the-badge&logo=patreon&logoColor=white)](https://patreon.com/domferr)

# Tiling Shell #

Tiling Shell 是一款 GNOME Shell 扩展。它在 GNOME 默认的双栏分屏基础上实现了现代化的窗口平铺系统，让你可以使用任意布局！支持在 **GNOME Shell 42 至 51** 上运行于 X11 和 Wayland：最新的 GNOME Shell 可以获得完整支持，旧版本也同样包含全部功能和错误修复！

- 🤩 首个也是唯一一个提供 Windows 11 风格**贴靠助手**的扩展
- 🖥️🖥️ 支持**多显示器**，即使各显示器的缩放比例不同也没问题！
- ⚙️ 使用**内置编辑器**管理、编辑、创建和删除布局
- 💡 布局并非严格限制，你可以按需**跨多个平铺区域**
- 🚀 自动匹配当前 GNOME 主题的界面风格，实现**无缝融合**！

<div align="center">
  <a href="https://extensions.gnome.org/extension/7065/tiling-shell/" >
      <img src="https://img.shields.io/badge/Install%20from-extensions.gnome.org-4A86CF?style=for-the-badge&logo=Gnome&logoColor=white"/>
  </a>
</div>

<img src="https://github.com/domferr/tilingshell/blob/main/doc/horiz_summary.jpg" align="center"/>

<details>
  <summary><span align="center">点击查看视频概览</span></summary>

  https://github.com/user-attachments/assets/2905f0a1-ecd4-47b5-a6bc-59f91716e685
</details>

遇到问题，或想提出新功能、参与贡献？请[提交 issue](https://github.com/domferr/tilingshell/issues)！

## 使用方法 ##

| [⬇️](#平铺系统) 平铺系统 | [⬇️](#贴靠助手) 贴靠助手 | [⬇️](#选择布局) 选择布局 | [⬇️](#选择多个平铺区域) 选择多个平铺区域 |
|:---|:---|:---|:---|
| [⬇️](#布局编辑器) **布局编辑器** | [⬇️](#智能调整大小) **智能调整大小** | [⬇️](#键盘平铺) **键盘平铺** | [⬇️](#边缘平铺) **边缘平铺** |
| [⬇️](#平铺按钮) **平铺按钮** | [⬇️](#按工作区布局) **按工作区布局** | [⬇️](#自动平铺) **自动平铺** | [⬇️](#平铺右键菜单) **平铺右键菜单** |
| [⬇️](#智能圆角) **智能圆角** | [⬇️](#窗口推荐) **窗口推荐**

## 🎉🎉 Tiling Shell 的给力支持者们！
感谢 :star2: **了不起的** <a href="https://patreon.com/domferr"><img src="https://img.shields.io/badge/Patreons-F96854?logo=patreon&logoColor=white)" height="14px"/><a/> 和所有在 <a href="https://ko-fi.com/domferr"><img src="https://img.shields.io/badge/_Ko--fi-794bc4?logo=ko-fi&logoColor=white" height="14px"/><a/> 上捐助的**每一位**！:medal_sports:Sean、Markus Huggler、Kostja Palović、Mike Empey、Miguel 和 Jesse Dhillon（Patreon）:medal_sports:，以及 Zorin OS、Nick、thy-fi、iatanas0v、Chris、wbezs、DaneshManoharan、Tamas、Ivan Banha 和更多在 Ko-fi 上支持的朋友！你们正在**让 Linux 窗口管理对每个人都更好**！

### 平铺系统 ###
拖动窗口时，按住 <kbd>CTRL</kbd> 键即可显示平铺布局（可在首选项中改为其他按键）。将窗口移到某个平铺区域上时，该区域会高亮显示。松开后，窗口就会放入高亮的平铺区域。

[tiling_system.webm](https://github.com/domferr/tilingshell/assets/14203981/a45ec416-ad39-458d-9b9f-cddce8b25666)

> 本扩展及其平铺系统也实现了 Windows PowerToys 的 FancyZones 功能！

<p align="right"><b>返回使用方法</b> <a href="#使用方法">⬆️</a></p>

### 贴靠助手 ###
拖动窗口时，贴靠助手会出现在屏幕顶部。将窗口移到贴靠助手附近即可激活它。保持拖动状态，将鼠标移到目标平铺区域，然后松开，窗口就会贴靠到所选区域！

[snap_assistant.webm](https://github.com/domferr/tilingshell/assets/14203981/33511582-fa92-445e-b1ba-8b08f9a8e43a)

> 贴靠助手的触发距离可在首选项中调整。

<p align="right"><b>返回使用方法</b> <a href="#使用方法">⬆️</a></p>

### 选择布局 ###
点击 Tiling Shell 的面板图标，即可看到可用布局。单击你喜欢的布局，它就会应用到每台显示器（如果你有多台显示器）。

[layout_selection.webm](https://github.com/domferr/tilingshell/assets/14203981/f4956a34-64e3-4c24-b177-8f9b08fcc45c)


<p align="right"><b>返回使用方法</b> <a href="#使用方法">⬆️</a></p>

### 选择多个平铺区域 ###

布局并非严格限制。你也可以同时选择多个平铺区域！只需在使用平铺系统时按住 <kbd>ALT</kbd> 键（可在首选项中改为其他按键）。

[multiple_selection.webm](https://github.com/domferr/tilingshell/assets/14203981/92b29130-260c-479d-9237-bf5c87427e52)


<p align="right"><b>返回使用方法</b> <a href="#使用方法">⬆️</a></p>

### 布局编辑器 ###

| 左右分割平铺区域 | 上下分割平铺区域 | 删除平铺区域 | 保存、关闭编辑器或打开菜单 |
|:---:|:---:|:---:|:---:|
| <kbd>左键单击</kbd> | <kbd>左键单击</kbd> + <kbd>CTRL</kbd> | <kbd>右键单击</kbd> | 点击面板上的 Tiling Shell 图标 <img src="https://github.com/domferr/tilingshell/assets/14203981/13e27ec1-6a5d-420f-a87f-8f3df0b34c92" width=96 />。 |

[layout_editor.webm](https://github.com/domferr/tilingshell/assets/14203981/c6e05589-69d9-4fa3-a4df-61ee875cf9e1)

<p align="right"><b>返回使用方法</b> <a href="#使用方法">⬆️</a></p>

### 智能调整大小 ###

你可以同时调整相邻平铺窗口的大小！

[Resizing tiled windows](https://github.com/domferr/tilingshell/assets/14203981/da4ef97e-cdbb-4981-a8ab-9ca8cd23d63d)

> 可在首选项中启用或禁用此功能。

<p align="right"><b>返回使用方法</b> <a href="#使用方法">⬆️</a></p>

### 键盘平铺 ###

使用键盘快捷键（<kbd>SUPER</kbd>+<kbd>←</kbd>/<kbd>↑</kbd>/<kbd>↓</kbd>/<kbd>→</kbd>）在平铺区域之间移动窗口。这些快捷键可在首选项中自定义！

[Tile with Keyboard Video](https://github.com/user-attachments/assets/6f8dedbb-2733-41d8-8a94-0fa62dffb915)

> 可在首选项中启用或禁用此功能。

<p align="right"><b>返回使用方法</b> <a href="#使用方法">⬆️</a></p>

### 边缘平铺 ###

将窗口拖到屏幕边缘即可平铺。

[Screencast from 2024-06-22 22-12-22.webm](https://github.com/domferr/tilingshell/assets/14203981/6e5a2ba9-cd38-44bb-b791-51e41e07f7a0)

<p align="right"><b>返回使用方法</b> <a href="#使用方法">⬆️</a></p>

### 平铺按钮 ###

右键单击窗口，即可使用自动平铺按钮和贴靠助手！自动平铺按钮会根据当前所选布局，将窗口平铺到最左侧或最右侧的空闲平铺区域。“移到最佳平铺区域”按钮会建议将窗口平铺到最接近屏幕中心的空闲区域。

[Screencast from 2024-07-13 18-21-57.webm](https://github.com/user-attachments/assets/8fd79faa-a476-4b55-b79c-6329e4b59519)

<p align="right"><b>返回使用方法</b> <a href="#使用方法">⬆️</a></p>

### 按工作区布局 ###

你可以为每台显示器的每个工作区分别选择喜欢的布局。

[per-workspace](https://github.com/user-attachments/assets/41226602-5950-47d1-bbf6-3d7ff3e265fb)

<p align="right"><b>返回使用方法</b> <a href="#使用方法">⬆️</a></p>

### 自动平铺 ###

新窗口创建后，会根据其他窗口的平铺位置和当前布局，自动移到最佳平铺区域。此功能默认关闭，可在首选项中启用。

[automatic_tiling](https://github.com/user-attachments/assets/76abc53f-2c6d-47ab-bee3-bbcdd946f2a1)

### 导出和导入布局 ###

*Tiling Shell* 支持将布局导入和导出为 JSON 文件。这样，你无需使用内置图形编辑器也能创建自定义布局，还可以与他人分享布局！如果想进一步了解布局文件的内容，请查看官方[文档](./doc/json-internal-documentation.md)（英文）。


<p align="right"><b>返回使用方法</b> <a href="#使用方法">⬆️</a></p>

### 平铺右键菜单 ###

右键单击窗口，即可使用自动平铺按钮和贴靠助手！这些按钮会根据当前所选布局，将窗口平铺到最左侧或最右侧的空闲平铺区域。“移到最佳平铺区域”按钮会建议将窗口平铺到最接近屏幕中心的空闲区域。

<p align="center"><img src="https://github.com/user-attachments/assets/d660779a-7549-4858-b149-59edad076483" width=520/></p>

<p align="center">查看演示视频，了解实际效果！</p>

[Screencast from 2024-07-13 18-21-57.webm](https://github.com/user-attachments/assets/8fd79faa-a476-4b55-b79c-6329e4b59519)

> 最初的想法是：将鼠标悬停在最大化按钮上时显示贴靠助手（就像 Windows 11 那样）。遗憾的是，GNOME 不允许我们处理最大化按钮的悬停事件，也无法在其旁边添加按钮……

<p align="right"><b>返回使用方法</b> <a href="#使用方法">⬆️</a></p>

### 智能圆角 ###

在 GNOME 中，不同窗口的圆角半径可能各不相同。由于无法获取窗口的圆角半径，围绕当前聚焦窗口绘制边框并不容易。现有的扩展都只是用固定值绘制边框，导致界面不够精致。Tiling Shell 会在运行时**动态**计算当前聚焦窗口的圆角半径。此外，如果你使用了自定义圆角半径的扩展或其他工具，边框也会随窗口圆角自适应！此功能也可在扩展首选项中启用或禁用。


<p align="center">
<img src="https://github.com/user-attachments/assets/cfaca5f9-d9b2-4739-9426-1aebb5f33c29" width=304 />
<img src="https://github.com/user-attachments/assets/8e68abff-66e5-4b85-a6ce-0bd2da7be166" width=332 />
</p>

<p align="right"><b>返回使用方法</b> <a href="#使用方法">⬆️</a></p>

### 窗口推荐 ###

使用平铺系统、贴靠助手或屏幕边缘平铺将窗口放入平铺区域后，你会看到用于填充剩余区域的其他窗口建议。打开的窗口太多？没问题！如果所有建议都放不下，你会看到一个**可滚动列表**，方便快速浏览。看看实际效果：

https://github.com/user-attachments/assets/fbf68458-199d-490b-90cf-3e976d5b511b

_我可以选择开启或关闭吗？_

可以。在扩展首选项中可以找到“窗口推荐”部分。你可以分别为平铺系统、贴靠助手和屏幕边缘启用或禁用窗口推荐。你可以只保留其中一项，也可以全部开启，按自己的需求和偏好进行个性化设置。

<p align="right"><b>返回使用方法</b> <a href="#使用方法">⬆️</a></p>

## 安装

本扩展已发布到 [extensions.gnome.org](https://extensions.gnome.org/extension/7065/tiling-shell/)！你可以从那里安装，也可以手动安装。通过 [extensions.gnome.org](https://extensions.gnome.org/extension/7065/tiling-shell/) 安装可以始终获得最新更新。

<div align="center">
  <a href="https://extensions.gnome.org/extension/7065/tiling-shell/" >
      <img src="https://img.shields.io/badge/Install%20from-extensions.gnome.org-4A86CF?style=for-the-badge&logo=Gnome&logoColor=white"/>
  </a>
</div>

### 手动安装
下载最新的[版本](https://github.com/domferr/tilingshell/releases)。解压下载的压缩包，将文件夹复制到 `~/.local/share/gnome-shell/extensions` 目录。之后需要重新加载 GNOME Shell（例如注销后重新登录）。然后启用扩展：
```bash
/usr/bin/gnome-extensions enable tilingshell@ferrarodomenico.com
```

### 从源码安装

克隆仓库，运行 ```npm i``` 安装依赖，然后运行 ```npm run build``` 构建扩展。最后运行以下命令安装扩展：
```bash
npm run install:extension
```
你可以重启 GNOME Shell，例如注销后重新登录；或在 X11 下按 `alt-F2` 并输入 `r` 原地重启，然后启用扩展。尽情使用吧！
也可以通过命令行启用：
```bash
/usr/bin/gnome-extensions enable tilingshell@ferrarodomenico.com
```

查看日志：

```bash
journalctl --follow /usr/bin/gnome-shell
```

查看首选项日志：

```bash
journalctl -f -o cat /usr/bin/gjs
```
### 卸载 Tiling Shell

卸载时，请先禁用扩展，再将其删除。可以通过命令行禁用：
```bash
/usr/bin/gnome-extensions disable tilingshell@ferrarodomenico.com
```

## 参与贡献

欢迎提交 [issue](https://github.com/domferr/tilingshell/issues/new/choose) 和 [Pull Request](https://github.com/domferr/tilingshell/pulls)！

### 如何添加新的快捷键

1. 编辑 `resources/schemas/org.gnome.shell.extensions.tilingshell.gschema.xml`，添加一个带有键名、默认空值和摘要的新键。例如，如果键名是 `highlight-current-window`、摘要为 `Minimize all the other windows and show only the focused window`，则添加以下内容：
```xml
<key type="as" name="highlight-current-window">
  <default><![CDATA[['']]]></default>
  <summary>Minimize all the other windows and show only the focused window</summary>
</key>
```

2. 编辑 `src/settings/settings.ts`，在静态常量列表末尾添加一个静态常量（例如[这里](https://github.com/domferr/tilingshell/blob/8a1f21620d5d8f1db7c5b6b45c0ef0c483801420/src/settings/settings.ts#L138)）。该静态常量必须是与键名相同的字符串；常量名必须以 `SETTING_` 开头，并将键名转为大写、用下划线连接。例如，如果键名是 `highlight-current-window`，则添加：
```js
static SETTING_HIGHLIGHT_CURRENT_WINDOW = 'highlight-current-window';
```

3. 编辑 `src/keybindings.ts`，添加一个与键名同名的信号。确保在参数类型列表中放入 `Meta.Display.$gtype` 以及你需要的所有参数类型（如果有）。例如，如果键名是 `highlight-current-window` 且不需要任何参数，则添加：
```js
'highlight-current-window': {
    param_types: [Meta.Display.$gtype], // Meta.Display,
},
```

4. 思路是：当用户按下快捷键时，Keybinding 单例类会发出该信号。为此，编辑 `src/keybindings.ts`，在快捷键被使用时发出信号，例如[这里](https://github.com/domferr/tilingshell/blob/8a1f21620d5d8f1db7c5b6b45c0ef0c483801420/src/keybindings.ts#L223)。例如，如果键名是 `highlight-current-window`，则添加：
```js
Main.wm.addKeybinding(
    Settings.SETTING_HIGHLIGHT_CURRENT_WINDOW,
    extensionSettings,
    Meta.KeyBindingFlags.NONE,
    Shell.ActionMode.NORMAL,
    (display: Meta.Display) => {
        this.emit('highlight-current-window', display);
    },
);
```
你可以在 `display` 之后添加所需的任何参数（如果有）。

5. 确保在禁用扩展时同时禁用快捷键。为此，编辑 `src/keybindings.ts` 移除快捷键，例如[这里](https://github.com/domferr/tilingshell/blob/8a1f21620d5d8f1db7c5b6b45c0ef0c483801420/src/keybindings.ts#L318)。例如，如果键名是 `highlight-current-window`，则添加：
```js
Main.wm.removeKeybinding(Settings.SETTING_HIGHLIGHT_CURRENT_WINDOW);
```

6. 现在，你可以在任何地方通过连接信号来监听快捷键。`src/extension.ts` 是一个合适的位置，例如[这里](https://github.com/domferr/tilingshell/blob/8a1f21620d5d8f1db7c5b6b45c0ef0c483801420/src/extension.ts#L264)。例如，如果键名是 `highlight-current-window`，则添加：
```js
this._signals.connect(
  this._keybindings,
  'highlight-current-window',
  (kb: KeyBindings, dp: Meta.Display) => {
      // handle the keybinding and perform the actions you want
      // to happen when the keybinding is used by the user
      ...
  },
);
```

7. 编辑 `src/prefs.ts`，让用户选择自己喜欢的快捷键。只需在 `keybindings` 数组中添加一个新条目即可。例如在[这里](https://github.com/domferr/tilingshell/blob/8a1f21620d5d8f1db7c5b6b45c0ef0c483801420/src/prefs.ts#L639)添加：
```js
[
    Settings.SETTING_HIGHLIGHT_CURRENT_WINDOW,
    _('Highlight focused window'),
    _('Minimize all the other windows and show only the focused window'),
    false,
    false,
],
```
第一个元素是设置键，第二个元素是标题，第三个元素是描述。第四个布尔值供首选项记录用户是否已设置该快捷键。最后一个布尔值表示该设置是否必须显示在主页面上；否则，用户需要展开可用快捷键列表才能访问。不过，用户设置的任何快捷键始终会显示在主页面上。
_请使用与第 1 步 schema 中相同的描述。_

如果遇到任何问题、疑问，或卡住了，欢迎直接提交包含已完成部分的 Pull Request。我很乐意提供帮助！

## Vagrant

如果出现以下提示，说明用于通过 SSH 连接虚拟机的私钥必须归运行 Vagrant 的用户所有。这是 SSH 的严格要求。请修正该私钥的所有者：

```
The private key to connect to the machine via SSH must be owned
by the user running Vagrant. This is a strict requirement from
SSH itself. Please fix the following key to be owned by the user
running Vagrant:
```

如果你使用的是 NTFS 文件系统，则需要将密钥移出：

```
mv /path/to/box/virtualbox/private_key $HOME/.ssh/vagrant_key
ln -sr $HOME/.ssh/vagrant_key /path/to/box/virtualbox/private_key
```
