package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/egoist/mygo"
)

type Library struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Notes []Note `json:"notes"`
}

type preferences struct {
	Directory string `json:"directory"`
}

type NotesService struct {
	mu          sync.RWMutex
	store       *vault
	settings    string
	restoreOnce sync.Once
}

func (service *NotesService) current() (*Library, error) {
	if service.store == nil {
		return nil, nil
	}
	notes, err := service.store.list()
	if err != nil {
		return nil, err
	}
	return &Library{service.store.id, filepath.Base(service.store.root.Name()), notes}, nil
}

func (service *NotesService) Current() (*Library, error) {
	service.mu.Lock()
	defer service.mu.Unlock()
	var restoreErr error
	service.restoreOnce.Do(func() {
		if service.store != nil {
			return
		}
		data, err := os.ReadFile(service.settings)
		if errors.Is(err, os.ErrNotExist) {
			return
		}
		var config preferences
		if err == nil {
			err = json.Unmarshal(data, &config)
		}
		if err == nil {
			service.store, err = openVault(config.Directory)
		}
		restoreErr = err
	})
	if restoreErr != nil {
		return nil, restoreErr
	}
	return service.current()
}

func (service *NotesService) Choose(ctx context.Context) (*Library, error) {
	paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{
		Parent: mygo.CallerWindow(ctx), Title: "选择笔记库", ButtonLabel: "打开", Directory: true, CreateDirectories: true,
	})
	if err != nil || len(paths) == 0 {
		return nil, err
	}
	return service.selectDirectory(paths[0])
}

func (service *NotesService) selectDirectory(directory string) (*Library, error) {
	service.mu.Lock()
	defer service.mu.Unlock()
	store, err := openVault(directory)
	if err != nil {
		return nil, err
	}
	notes, err := store.list()
	if err == nil {
		err = service.remember(directory)
	}
	if err != nil {
		store.root.Close()
		return nil, err
	}
	if service.store != nil {
		service.store.root.Close()
	}
	service.store = store
	return &Library{store.id, filepath.Base(directory), notes}, nil
}

func (service *NotesService) remember(directory string) error {
	if err := os.MkdirAll(filepath.Dir(service.settings), 0o700); err != nil {
		return err
	}
	file, err := os.CreateTemp(filepath.Dir(service.settings), ".preferences-")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	if err := errors.Join(json.NewEncoder(file).Encode(preferences{directory}), file.Close()); err != nil {
		return err
	}
	return os.Rename(file.Name(), service.settings)
}

func (service *NotesService) matches(id string) bool {
	return service.store != nil && service.store.id == id
}

func (service *NotesService) Create(id string) (Note, error) {
	service.mu.Lock()
	defer service.mu.Unlock()
	if !service.matches(id) {
		return Note{}, errors.New("笔记库已切换")
	}
	return service.store.create()
}

func (service *NotesService) Save(id, name, revision, markdown string) (Note, error) {
	service.mu.Lock()
	defer service.mu.Unlock()
	if !service.matches(id) {
		return Note{}, errors.New("笔记库已切换")
	}
	return service.store.save(name, revision, markdown)
}

func (service *NotesService) Upload(id, notePath, encoded string) (string, error) {
	service.mu.Lock()
	defer service.mu.Unlock()
	if !service.matches(id) {
		return "", errors.New("笔记库已切换")
	}
	return service.store.upload(notePath, encoded)
}

func (service *NotesService) serveImage(response http.ResponseWriter, request *http.Request) {
	id, name, _ := strings.Cut(strings.TrimPrefix(request.URL.Path, "/"), "/")
	if request.Method != http.MethodGet && request.Method != http.MethodHead || request.URL.Host != "localhost" || !validPath(name) {
		http.NotFound(response, request)
		return
	}
	service.mu.RLock()
	if !service.matches(id) {
		service.mu.RUnlock()
		http.NotFound(response, request)
		return
	}
	file, info, err := service.store.regularFile(name)
	service.mu.RUnlock()
	if err != nil {
		http.NotFound(response, request)
		return
	}
	defer file.Close()
	var header [512]byte
	count, _ := file.ReadAt(header[:], 0)
	mime := http.DetectContentType(header[:count])
	if _, supported := imageExtensions[mime]; !supported {
		http.NotFound(response, request)
		return
	}
	response.Header().Set("Content-Type", mime)
	response.Header().Set("X-Content-Type-Options", "nosniff")
	http.ServeContent(response, request, info.Name(), info.ModTime(), file)
}
