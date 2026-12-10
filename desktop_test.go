package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"log"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo"
)

const sampleNote = "---\n类型: 野外记录\n状态: 草稿\n---\n# 北山步道 · 四月踏勘\n\n从龙井村出发，沿茶园边缘走到观景台。东侧那段石阶雨后容易打滑，下次绕南坡。\n\n#户外/徒步 #记录\n\n## 海拔与坡度\n\n在第一个路口记录起点海拔。水平距离为 $d$、高差为 $h$ 时，可以用下式估计平均坡度。\n\n$$\n\\theta = \\arctan\\!\\left(\\frac{h}{d}\\right)\n$$\n\n![路线海拔示意](attachments/elevation.png)\n\n## 下次出发前\n\n- [ ] 下载离线地图\n- [x] 记录补水点\n"

func TestMain(tests *testing.M) {
	output := os.Getenv("BEAR_DESKTOP_SMOKE")
	if output == "" {
		os.Exit(tests.Run())
	}
	if err := desktopSmoke(output); err != nil {
		log.Fatal(err)
	}
}

func desktopSmoke(output string) error {
	work, err := os.MkdirTemp("", "bear-desktop-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(work)
	directory := filepath.Join(work, "野外笔记")
	if err := writeSmokeVault(directory); err != nil {
		return err
	}
	if err := os.MkdirAll(output, 0o755); err != nil {
		return err
	}
	service := &NotesService{settings: filepath.Join(work, "preferences.json")}
	mygo.SetFrontend(os.DirFS("dist"))
	mygo.Bind(service)
	result := make(chan error, 1)
	fuse := time.AfterFunc(time.Minute, func() { log.Fatal("desktop smoke timed out") })
	defer fuse.Stop()
	err = runApp(service, func(window *mygo.Window) {
		go func() {
			check := func() error { return checkDesktop(window, service, directory, output) }
			if os.Getenv("BEAR_SMOKE_RESTORE") != "" {
				check = func() error {
					// The welcome screen leaves the workspace inert but laid out.
					return awaitPage(window.Page(), "typeof flushNotes === 'function' && ("+restoredPaneWidths+")")
				}
			}
			if err := check(); err != nil {
				log.Fatal(err)
			}
			result <- nil
			mygo.App.Quit()
		}()
	})
	if err != nil {
		return err
	}
	select {
	case err := <-result:
		if os.Getenv("BEAR_SMOKE_RESTORE") != "" {
			log.Print("desktop: restored both pane widths in a new process")
			return err
		}
		if err != nil {
			return err
		}
		snapshot, err := service.Current()
		if err != nil {
			return err
		}
		for _, note := range snapshot.Notes {
			if strings.Contains(note.Markdown, "退出前写入") {
				log.Print("desktop: quitting flushed the latest edit")
				return nil
			}
		}
		return fmt.Errorf("quit did not flush the most recent edit")
	default:
		return fmt.Errorf("desktop app quit before checks finished")
	}
}

const restoredPaneWidths = `Math.abs(document.querySelector('#sidebar').getBoundingClientRect().width - 280) < 1 &&
	Math.abs(document.querySelector('#notes-pane').getBoundingClientRect().width - 380) < 1`

func checkDesktop(window *mygo.Window, service *NotesService, directory, output string) error {
	page := window.Page()
	if err := awaitPage(page, "typeof flushNotes === 'function' && !document.querySelector('#first-library').disabled && !document.querySelector('#welcome').hidden"); err != nil {
		return err
	}
	branding, err := page.Eval(`return document.title + ' / ' + document.querySelector('#vault-name').textContent`)
	if err != nil || branding != "Margo / Margo" {
		return fmt.Errorf("welcome branding: got %v, want Margo / Margo: %v", branding, err)
	}
	if picker := os.Getenv("BEAR_SMOKE_PICKER"); picker != "" {
		if _, err := page.Eval("document.querySelector('#first-library').click()"); err != nil {
			return err
		}
		if logs, err := exec.Command(picker, strconv.Itoa(os.Getpid()), directory).CombinedOutput(); err != nil {
			return fmt.Errorf("native picker: %w: %s", err, logs)
		} else if len(logs) > 0 {
			log.Print(string(logs))
		}
	} else {
		if _, err := service.selectDirectory(directory); err != nil {
			return err
		}
		page.Reload()
	}
	if err := awaitPage(page, `document.querySelector('h1#list-heading').textContent === '全部笔记' &&
		document.querySelector('#editor h1')?.textContent.includes('北山步道') &&
		document.querySelectorAll('.formula .katex').length === 3 &&
		document.querySelector('#editor img')?.naturalWidth > 0 &&
		document.querySelector('#yaml').value.includes('类型: 野外记录') &&
		!document.querySelector('#editor').textContent.includes('类型: 野外记录')`); err != nil {
		if picker := os.Getenv("BEAR_SMOKE_PICKER"); picker != "" {
			state, _ := page.Eval(`({welcome: !document.querySelector('#welcome').hidden, name: document.querySelector('#vault-name').textContent, error: document.querySelector('#welcome-error').textContent, feedback: document.querySelector('#feedback-text').textContent})`)
			log.Printf("picker page: %v", state)
		}
		return err
	}
	log.Print("desktop: library, YAML, relative image, inline and block KaTeX")
	quiet, err := page.Eval(`
		const visible = el => el.getClientRects().length > 0;
		return ![...document.querySelectorAll('#formatting button')].some(visible)
			&& !visible(document.querySelector('#metadata'));
	`)
	if err != nil || quiet != true {
		return fmt.Errorf("format controls or note properties visible before opening: %v, %v", quiet, err)
	}
	controls, err := page.Eval(`
		const trigger = document.querySelector('#toggle-format');
		trigger.click();
		const commands = [...document.querySelectorAll('#formatting button')];
		const available = commands.length === 6 && commands.every(button => button.getClientRects().length);
		trigger.click();
		return available && commands.every(button => !button.getClientRects().length);
	`)
	if err != nil || controls != true {
		return fmt.Errorf("opening and closing format commands: %v, %v", controls, err)
	}
	if err := checkPaneResizing(window, output); err != nil {
		return err
	}
	ready, err := page.Eval(`
		const formula = document.querySelector('.formula-inline');
		formula.querySelector('button').click();
		const source = formula.querySelector('input');
		source.value = 'd^2';
		source.dispatchEvent(new Event('input', {bubbles: true}));
		const preview = !source.hidden && formula.querySelector('.katex annotation').textContent === 'd^2';
		document.querySelector('#editor .ProseMirror').focus();
		const saved = await flushNotes();
		return preview && source.hidden && saved;
	`)
	if err != nil || ready != true {
		return fmt.Errorf("formula edit: %v, %v", ready, err)
	}
	text, err := os.ReadFile(filepath.Join(directory, "北山步道.md"))
	const expectedFrontmatter = "---\n类型: 野外记录\n状态: 草稿\n---\n"
	if err != nil || !strings.Contains(string(text), "$d^2$") || !strings.HasPrefix(string(text), expectedFrontmatter) {
		return fmt.Errorf("formula/frontmatter persistence: %v, %s", err, text)
	}
	ready, err = page.Eval(`
		document.querySelector('#toggle-metadata').click();
		const metadata = document.querySelector('#yaml');
		if (!metadata.getClientRects().length) return false;
		metadata.value = '类型: 野外记录\n状态: 已核对';
		metadata.dispatchEvent(new Event('input', {bubbles: true}));
		return await flushNotes();
	`)
	if err != nil || ready != true {
		return fmt.Errorf("frontmatter edit: %v, %v", ready, err)
	}
	text, err = os.ReadFile(filepath.Join(directory, "北山步道.md"))
	if err != nil || !strings.HasPrefix(string(text), "---\n类型: 野外记录\n状态: 已核对\n---\n") {
		return fmt.Errorf("frontmatter edit was not written: %s, %v", text, err)
	}
	if _, err := page.Eval(`document.querySelector('#toggle-metadata').click()`); err != nil {
		return err
	}
	if !strings.Contains(string(text), "- [ ] 下载离线地图") {
		return fmt.Errorf("task list was not preserved on edit")
	}
	if err := checkUploads(window, directory); err != nil {
		return err
	}
	if _, err := page.Eval(`document.querySelector('button[title="#户外/徒步"]').click()`); err != nil {
		return err
	}
	if err := awaitPage(page, `document.querySelectorAll('.note-row').length === 1 && document.querySelector('.note-row').title === '北山步道.md'`); err != nil {
		return err
	}
	if _, err := page.Eval(`document.querySelector('#toggle-panes').click(); document.querySelector('#new-note').click()`); err != nil {
		return err
	}
	if err := awaitPage(page, `document.querySelector('#sidebar').inert && document.querySelector('.note-row[aria-current]')?.textContent.includes('无标题')`); err != nil {
		return err
	}
	ready, err = page.Eval(`
		const editor = document.querySelector('#editor .ProseMirror');
		editor.focus();
		document.execCommand('insertText', false, '原生保存检查');
		return await flushNotes();
	`)
	if err != nil || ready != true {
		return fmt.Errorf("new note edit: %v, %v", ready, err)
	}
	if err := awaitPage(page, `document.querySelector('.note-row[aria-current]')?.textContent.includes('原生保存检查')`); err != nil {
		return err
	}
	service.mu.RLock()
	defer service.mu.RUnlock()
	snapshot, err := service.current()
	if err != nil {
		return err
	}
	for _, note := range snapshot.Notes {
		if strings.Contains(note.Markdown, "原生保存检查") {
			log.Print("desktop: two themes, focus mode, nested tag filter, create and save to disk")
			_, err := page.Eval(`document.execCommand('insertText', false, '退出前写入')`)
			return err
		}
	}
	return fmt.Errorf("new note content missing on disk")
}

func awaitPage(page *mygo.Page, expression string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	var lastErr error
	for ctx.Err() == nil {
		ready, err := page.EvalContext(ctx, expression)
		if err == nil && ready == true {
			return nil
		}
		lastErr = err
		time.Sleep(85 * time.Millisecond)
	}
	return fmt.Errorf("webview assertion: %s (last error: %v)", expression, lastErr)
}

func checkPaneResizing(window *mygo.Window, output string) error {
	page := window.Page()
	ready, err := page.Eval(`
		const handles = [...document.querySelectorAll('[role="separator"]')];
		return handles.length === 2 && handles.every(handle => handle.getBoundingClientRect().width >= 6);
	`)
	if err != nil || ready != true {
		return fmt.Errorf("two visible resize handles: %v, %v", ready, err)
	}
	window.SetContentSize(1280, 800)
	if err := awaitPage(page, "innerWidth === 1280"); err != nil {
		return err
	}
	if err := captureThemes(window, output); err != nil {
		return err
	}

	ready, err = page.Eval(`
		const press = (id, key, shiftKey = false) => document.getElementById(id)
			.dispatchEvent(new KeyboardEvent('keydown', {key, shiftKey, cancelable: true}));
		press('sidebar-resizer', 'End');
		press('list-resizer', 'End');
		await new Promise(resolve => setTimeout(resolve, 250));
		const width = selector => document.querySelector(selector).getBoundingClientRect().width;
		const capped = width('#sidebar') === 360 && width('#notes-pane') === 480 && width('.editor-pane') >= 400;
		press('sidebar-resizer', 'Home');
		press('list-resizer', 'Home');
		await new Promise(resolve => setTimeout(resolve, 250));
		const minimums = width('#sidebar') === 168 && width('#notes-pane') === 220;
		return capped && minimums;
	`)
	if err != nil || ready != true {
		return fmt.Errorf("pane limits: %v, %v", ready, err)
	}
	if helper := os.Getenv("BEAR_SMOKE_CAPTURE"); helper != "" {
		for _, move := range []struct {
			handle string
			delta  int
		}{
			{"sidebar-resizer", 136}, {"sidebar-resizer", -24},
			{"list-resizer", 184}, {"list-resizer", -24},
		} {
			if err := dragPane(page, helper, move.handle, move.delta); err != nil {
				return err
			}
		}
		log.Print("desktop: dragged both pane separators in both directions")
	} else {
		_, err := page.Eval(`
			const grow = (id, count, shiftKey) => {
				const handle = document.getElementById(id);
				for (let i = 0; i < count; i++) {
					handle.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', shiftKey}));
				}
			};
			grow('sidebar-resizer', 3, true);
			grow('sidebar-resizer', 2, false);
			grow('list-resizer', 5, true);
		`)
		if err != nil {
			return err
		}
	}
	if err := awaitPage(page, restoredPaneWidths); err != nil {
		return err
	}

	window.SetContentSize(960, 640)
	if err := awaitPage(page, "innerWidth === 960 && document.querySelector('.editor-pane').getBoundingClientRect().width === 400"); err != nil {
		return err
	}
	window.SetContentSize(1280, 800)
	if err := awaitPage(page, restoredPaneWidths); err != nil {
		return err
	}
	if _, err := page.Eval("document.querySelector('#toggle-panes').click()"); err != nil {
		return err
	}
	if err := awaitPage(page, `document.querySelector('#sidebar').getBoundingClientRect().width === 0 &&
		document.querySelector('#notes-pane').getBoundingClientRect().width === 0 &&
		[...document.querySelectorAll('[role="separator"]')].every(handle => !handle.getClientRects().length)`); err != nil {
		return err
	}
	if _, err := page.Eval("document.querySelector('#toggle-panes').click()"); err != nil {
		return err
	}
	if err := awaitPage(page, restoredPaneWidths); err != nil {
		return err
	}

	if _, err := page.Eval(`
		await document.fonts.ready;
		await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
	`); err != nil {
		return err
	}
	if err := captureDesktop(window, filepath.Join(output, "macos-resized.png")); err != nil {
		return err
	}

	if _, err := page.Eval("document.documentElement.dataset.beforeReload = 'true'"); err != nil {
		return err
	}
	page.Reload()
	if err := awaitPage(page, "!document.documentElement.dataset.beforeReload && document.querySelector('.formula-inline button') && ("+restoredPaneWidths+")"); err != nil {
		return err
	}
	log.Print("desktop: pane limits, editor width, collapse, expand and reload")
	return nil
}

func dragPane(page *mygo.Page, helper, id string, delta int) error {
	script := fmt.Sprintf(`
		const separator = document.getElementById(%q);
		const handle = separator.getBoundingClientRect();
		const pane = document.getElementById(separator.getAttribute('aria-controls')).getBoundingClientRect();
		return [Math.round(handle.x + handle.width / 2), Math.round(handle.y + 70), Math.round(pane.width)].join(' ');
	`, id)
	value, err := page.Eval(script)
	coords, ok := value.(string)
	fields := strings.Fields(coords)
	if err != nil || !ok || len(fields) != 3 {
		return fmt.Errorf("resize handle geometry: %v, %v", value, err)
	}
	width, err := strconv.Atoi(fields[2])
	if err != nil {
		return err
	}
	if logs, err := exec.Command(helper, strconv.Itoa(os.Getpid()), "--drag", fields[0], fields[1], strconv.Itoa(delta)).CombinedOutput(); err != nil {
		return fmt.Errorf("native drag on %s: %w: %s", id, err, logs)
	}
	return awaitPage(page, fmt.Sprintf(`
		Math.abs(document.getElementById(document.getElementById(%q).getAttribute('aria-controls'))
			.getBoundingClientRect().width - %d) < 1
	`, id, width+delta))
}

func captureThemes(window *mygo.Window, output string) error {
	for _, theme := range []string{"light", "dark"} {
		quoted, _ := json.Marshal(theme)
		ready, err := window.Page().Eval(`
			if (document.documentElement.dataset.theme !== ` + string(quoted) + `) document.querySelector('#toggle-theme').click();
			await document.fonts.ready;
			await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
			return document.documentElement.dataset.theme === ` + string(quoted) + `;
		`)
		if err != nil || ready != true {
			return fmt.Errorf("set theme %s: %v, %v", theme, ready, err)
		}
		if err := captureDesktop(window, filepath.Join(output, "macos-"+theme+".png")); err != nil {
			return err
		}
	}
	return nil
}

func captureDesktop(window *mygo.Window, path string) error {
	if capture := os.Getenv("BEAR_SMOKE_CAPTURE"); capture != "" {
		if logs, err := exec.Command(capture, strconv.Itoa(os.Getpid()), "--capture", path).CombinedOutput(); err != nil {
			return fmt.Errorf("capture window: %w: %s", err, logs)
		}
		return nil
	}
	data, err := window.CapturePage()
	if err != nil {
		return err
	}
	return os.WriteFile(path, data, 0o644)
}

func checkUploads(window *mygo.Window, directory string) error {
	testImage, err := os.ReadFile(filepath.Join(directory, "attachments", "elevation.png"))
	if err != nil {
		return err
	}
	imageData := base64.StdEncoding.EncodeToString(testImage)
	for index, kind := range []string{"paste", "drop"} {
		if _, err := window.Page().Eval(`
			const editor = document.querySelector('#editor .ProseMirror');
			editor.focus();
			const range = document.createRange();
			range.selectNodeContents(editor);
			range.collapse(false);
			window.getSelection().removeAllRanges();
			window.getSelection().addRange(range);
			const bytes = Uint8Array.from(atob('` + imageData + `'), letter => letter.charCodeAt(0));
			const data = new DataTransfer();
			data.items.add(new File([bytes], 'smoke.png', {type: 'image/png'}));
			const target = editor.querySelector('h1').getBoundingClientRect();
			const event = '` + kind + `' === 'paste'
				? new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true})
				: new DragEvent('drop', {dataTransfer: data, clientX: target.x + 15, clientY: target.y + 8, bubbles: true, cancelable: true});
			editor.dispatchEvent(event);
		`); err != nil {
			return err
		}
		if err := awaitPage(window.Page(), fmt.Sprintf(`Array.from(document.querySelectorAll('#editor img')).filter(image => image.naturalWidth > 0).length === %d`, index+2)); err != nil {
			return fmt.Errorf("%s: %w", kind, err)
		}
	}
	ready, err := window.Page().Eval(`flushNotes()`)
	if err != nil || ready != true {
		return fmt.Errorf("image save: %v, %v", ready, err)
	}
	content, err := os.ReadFile(filepath.Join(directory, "北山步道.md"))
	if err != nil || strings.Count(string(content), "(attachments/") != 3 || strings.Contains(string(content), "note-image://") {
		return fmt.Errorf("relative attachments not saved: %v, %s", err, content)
	}
	files, err := os.ReadDir(filepath.Join(directory, "attachments"))
	if err != nil || len(files) != 3 {
		return fmt.Errorf("attachment files: %v, %v", files, err)
	}
	log.Print("desktop: paste and drop wrote two raster images and rendered both via note-image")
	return nil
}

func writeSmokeVault(directory string) error {
	if err := os.MkdirAll(filepath.Join(directory, "attachments"), 0o755); err != nil {
		return err
	}
	fixtures := map[string]string{
		"晨间观鸟.md": "# 晨间观鸟\n\n六点半到水库，芦苇边有白鹭。\n沿堤往北，留意背光时的声音。\n\n#户外/观鸟\n",
		"咖啡手记.md": "# 咖啡手记\n\n调细一格研磨，粉水比 1:16。\n下一次用相同水温复测。\n\n#生活/咖啡\n",
		"随身清单.md": "# 随身清单\n\n- [ ] 确认备用电池\n- [x] 带水和风衣\n",
		"读书摘录.md": "# 读书摘录\n\n记录段落和阅读时想到的问题。\n下次从第二章继续。\n\n#阅读\n",
		"北山步道.md": sampleNote,
	}
	order := []string{"北山步道.md", "晨间观鸟.md", "咖啡手记.md", "随身清单.md", "读书摘录.md"}
	for index, name := range order {
		target := filepath.Join(directory, name)
		if err := os.WriteFile(target, []byte(fixtures[name]), 0o644); err != nil {
			return err
		}
		modified := time.Now().Add(time.Duration(-index*260-6) * time.Minute)
		if err := os.Chtimes(target, modified, modified); err != nil {
			return err
		}
	}
	file, err := os.Create(filepath.Join(directory, "attachments", "elevation.png"))
	if err != nil {
		return err
	}
	defer file.Close()
	chart := image.NewRGBA(image.Rect(0, 0, 600, 200))
	for column := range 600 {
		x := float64(column) / 600
		ridge := int(144 - 93*x - 21*math.Sin(x*10) - 10*math.Sin(x*24))
		for row := range 200 {
			shade := color.RGBA{246, 247, 243, 255}
			if row >= ridge {
				shade = color.RGBA{204, 223, 214, 255}
			}
			if row == ridge || row == ridge+1 {
				shade = color.RGBA{72, 121, 111, 255}
			} else if row%40 == 0 || column%100 == 0 {
				shade = color.RGBA{184, 201, 190, 255}
			}
			chart.SetRGBA(column, row, shade)
		}
	}
	return png.Encode(file, chart)
}
