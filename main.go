package main

import (
	"context"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"sync/atomic"
	"time"

	"github.com/egoist/mygo"
)

const appName = "Margo"

func main() {
	config, err := os.UserConfigDir()
	if err != nil {
		log.Fatal(err)
	}
	service := &NotesService{settings: filepath.Join(config, "local.bear-markdown", "preferences.json")}
	mygo.Bind(service)
	if len(os.Args) == 2 && os.Args[1] == "--generate-bindings" {
		if err := mygo.WriteTypeScript("src/mygo.ts"); err != nil {
			log.Fatal(err)
		}
		return
	}
	if err := runApp(service, nil); err != nil {
		log.Fatal(err)
	}
}

func runApp(service *NotesService, onWindow func(*mygo.Window)) error {
	mygo.App.SetName(appName)
	mygo.Protocol.HandleFunc("note-image", service.serveImage)
	mygo.App.SetMenu(mygo.NewMenu([]*mygo.MenuItem{
		{Role: mygo.RoleAppMenu}, {Role: mygo.RoleFileMenu}, {Role: mygo.RoleEditMenu}, {Role: mygo.RoleWindowMenu},
	}))
	mygo.App.WhenReady(func() {
		window := mygo.NewWindow(mygo.WindowOptions{
			Title: appName, URL: "/", Width: 1280, Height: 800, MinWidth: 960, MinHeight: 640,
			TitleBarStyle: mygo.TitleBarHiddenInset, BackgroundColor: "light-dark(#FFFFFF, #141415)",
		})
		window.Page().OnWillNavigate(func(event *mygo.NavigateEvent) {
			target, err := url.Parse(event.URL)
			if err == nil && target.Scheme == "mygo" && target.Host == "localhost" {
				return
			}
			event.PreventDefault()
			if err == nil && event.UserInitiated && (target.Scheme == "https" || target.Scheme == "http") {
				go mygo.Shell.OpenExternal(event.URL)
			}
		})
		var pending, approved, closed atomic.Bool
		flush := func(finish func()) {
			if !pending.CompareAndSwap(false, true) {
				return
			}
			go func() {
				defer pending.Store(false)
				ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
				defer cancel()
				ready, err := window.Page().EvalContext(ctx, "return await (globalThis.flushNotes?.() ?? true)")
				if err == nil && ready == true {
					approved.Store(true)
					finish()
				}
			}()
		}
		window.OnClose(func(event *mygo.CloseEvent) {
			if !approved.Load() {
				event.PreventDefault()
				flush(window.Close)
			}
		})
		window.OnClosed(func() { closed.Store(true) })
		mygo.App.OnBeforeQuit(func(event *mygo.QuitEvent) {
			if !approved.Load() && !closed.Load() && !event.SessionEnding {
				event.PreventDefault()
				flush(mygo.App.Quit)
			}
		})
		if onWindow != nil {
			onWindow(window)
		}
	})
	return mygo.App.Run()
}
