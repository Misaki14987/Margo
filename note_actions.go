package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode"

	"github.com/egoist/mygo"
)

func (service *NotesService) Today(id string) (Note, error) {
	service.mu.Lock()
	defer service.mu.Unlock()
	if !service.matches(id) {
		return Note{}, errors.New("笔记库已切换")
	}
	date := time.Now().Format(time.DateOnly)
	name := date + ".md"
	err := service.store.writeNew(name, []byte("# "+date+"\n\n"), 0o644)
	if err != nil && !errors.Is(err, os.ErrExist) {
		return Note{}, err
	}
	note, _, err := service.store.read(name)
	return note, err
}

func (service *NotesService) BlogDraft(id string) (Note, error) {
	service.mu.Lock()
	defer service.mu.Unlock()
	if !service.matches(id) {
		return Note{}, errors.New("笔记库已切换")
	}
	now := time.Now()
	markdown := "---\ntitle: \"\"\npubDate: " + now.Format(time.DateOnly) + "\ndraft: true\nauthor: M1saK1\nkind: article\ndescription: \"\"\ntags: []\n---\n"
	return service.store.createWithContent(now, markdown)
}

func (service *NotesService) Rename(id, name, revision, newName string) (Note, error) {
	service.mu.Lock()
	defer service.mu.Unlock()
	if !service.matches(id) {
		return Note{}, errors.New("笔记库已切换")
	}
	newName = strings.TrimSpace(newName)
	if newName == "" || strings.HasPrefix(newName, ".") || strings.ContainsAny(newName, "/\\:") || strings.IndexFunc(newName, unicode.IsControl) >= 0 {
		return Note{}, errors.New("请输入有效的笔记文件名")
	}
	if !strings.EqualFold(filepath.Ext(newName), ".md") {
		newName += ".md"
	}
	note, _, err := service.store.checkRevision(name, revision)
	if err != nil {
		return Note{}, err
	}
	directory := filepath.Dir(name)
	target := filepath.Join(directory, newName)
	if target == name {
		return note, nil
	}
	if err := renameNoteExclusive(service.store.root, name, target); err != nil {
		if errors.Is(err, os.ErrExist) {
			return Note{}, errors.New("同名笔记已存在")
		}
		return Note{}, err
	}
	note.Path = target
	return note, nil
}

func (service *NotesService) Trash(id, name, revision string) error {
	service.mu.Lock()
	defer service.mu.Unlock()
	if !service.matches(id) {
		return errors.New("笔记库已切换")
	}
	store := service.store
	if _, _, err := store.checkRevision(name, revision); err != nil {
		return err
	}
	target := filepath.Join(store.root.Name(), name)
	scoped, err := store.root.Lstat(name)
	if err != nil {
		return err
	}
	current, err := os.Lstat(target)
	if err != nil {
		return err
	}
	if !scoped.Mode().IsRegular() || !os.SameFile(scoped, current) {
		return errors.New("笔记路径已变更，请重新打开笔记库")
	}
	return mygo.Shell.TrashItem(target)
}
