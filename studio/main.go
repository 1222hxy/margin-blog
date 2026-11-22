package main

import (
	"embed"
	"log"
	"net/http"
	"os"
	"strings"
	"sync/atomic"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

//go:embed all:frontend/dist
var frontend embed.FS

func main() {
	studio, err := newStudio(os.Getenv("MARGIN_STUDIO_HOME"))
	if err != nil {
		log.Fatal(err)
	}
	defer studio.db.Close()
	defer studio.closePreviews()
	files := application.AssetFileServerFS(frontend)
	app := application.New(application.Options{Name: "MARGIN Studio", Services: []application.Service{application.NewService(studio)}, Assets: application.AssetOptions{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if key, ok := strings.CutPrefix(r.URL.Path, "/__studio_assets/"); ok {
			studio.serveAsset(w, r, key)
			return
		}
		files.ServeHTTP(w, r)
	})}})
	window := app.Window.NewWithOptions(application.WebviewWindowOptions{Title: "MARGIN Studio", Width: 1380, Height: 880, MinWidth: 390, MinHeight: 420, URL: "/", BackgroundColour: application.NewRGB(250, 250, 250)})
	var closeAllowed atomic.Bool
	studio.closeWindow = func() { closeAllowed.Store(true); window.Close() }
	window.RegisterHook(events.Common.WindowClosing, func(e *application.WindowEvent) {
		if !closeAllowed.Load() {
			e.Cancel()
			app.Event.Emit("studio:close-request")
		}
	})
	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
