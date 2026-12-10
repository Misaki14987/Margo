package main

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"
)

const maxImageBytes = 20 << 20

var imageExtensions = map[string]string{
	"image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp",
}

type Note struct {
	Path     string `json:"path"`
	Markdown string `json:"markdown"`
	Modified int64  `json:"modified"`
	Revision string `json:"revision"`
}

type vault struct {
	root *os.Root
	id   string
}

func openVault(directory string) (*vault, error) {
	root, err := os.OpenRoot(directory)
	if err != nil {
		return nil, err
	}
	return &vault{root: root, id: rand.Text()}, nil
}

func validPath(name string) bool {
	return name != "." && fs.ValidPath(name) && !strings.ContainsAny(name, "\\\x00")
}

func validNote(name string) bool {
	return validPath(name) && strings.EqualFold(filepath.Ext(name), ".md")
}

func (store *vault) regularFile(name string) (*os.File, fs.FileInfo, error) {
	file, err := store.root.OpenFile(name, os.O_RDONLY|syscall.O_NONBLOCK, 0)
	if err != nil {
		return nil, nil, err
	}
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		file.Close()
		return nil, nil, errors.New("无法读取普通文件")
	}
	return file, info, nil
}

func (store *vault) read(name string) (Note, fs.FileMode, error) {
	if !validNote(name) {
		return Note{}, 0, errors.New("笔记路径无效")
	}
	file, info, err := store.regularFile(name)
	if err != nil {
		return Note{}, 0, err
	}
	defer file.Close()
	content, err := io.ReadAll(file)
	if err != nil || !utf8.Valid(content) {
		return Note{}, 0, errors.New("无法读取 UTF-8 笔记")
	}
	hash := sha256.Sum256(content)
	return Note{name, string(content), info.ModTime().UnixMilli(), hex.EncodeToString(hash[:])}, info.Mode().Perm(), nil
}

func (store *vault) list() ([]Note, error) {
	notes := []Note{}
	err := fs.WalkDir(store.root.FS(), ".", func(name string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if name != "." && entry.IsDir() && strings.HasPrefix(entry.Name(), ".") {
			return fs.SkipDir
		}
		if entry.Type().IsRegular() && validNote(name) {
			note, _, err := store.read(name)
			if err != nil {
				return err
			}
			notes = append(notes, note)
		}
		return nil
	})
	return notes, err
}

func (store *vault) create() (Note, error) {
	return store.createWithContent(time.Now(), "")
}

func (store *vault) createWithContent(now time.Time, markdown string) (Note, error) {
	name := now.Format("20060102-150405") + "-" + strings.ToLower(rand.Text()[:8]) + ".md"
	if err := store.writeNew(name, []byte(markdown), 0o644); err != nil {
		return Note{}, err
	}
	note, _, err := store.read(name)
	return note, err
}

func (store *vault) writeNew(name string, content []byte, mode fs.FileMode) error {
	file, err := store.root.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, mode)
	if err != nil {
		return err
	}
	_, writeErr := file.Write(content)
	if err := errors.Join(writeErr, file.Sync(), file.Close()); err != nil {
		store.root.Remove(name)
		return err
	}
	return nil
}

func (store *vault) checkRevision(name, revision string) (Note, fs.FileMode, error) {
	current, mode, err := store.read(name)
	if err != nil {
		return Note{}, 0, err
	}
	if revision != current.Revision {
		return Note{}, 0, errors.New("文件已在其他应用中修改，当前编辑未写入。可复制当前内容后重新打开笔记库。")
	}
	return current, mode, nil
}

func (store *vault) save(name, revision, markdown string) (Note, error) {
	current, mode, err := store.checkRevision(name, revision)
	if err != nil {
		return Note{}, err
	}
	if markdown == current.Markdown {
		return current, nil
	}
	temporary := filepath.Join(filepath.Dir(name), ".note-"+rand.Text()+".tmp")
	if err := store.writeNew(temporary, []byte(markdown), mode); err != nil {
		return Note{}, err
	}
	defer store.root.Remove(temporary)
	if err := store.root.Rename(temporary, name); err != nil {
		return Note{}, err
	}
	note, _, err := store.read(name)
	return note, err
}

func (store *vault) upload(notePath, encoded string) (string, error) {
	if !validNote(notePath) {
		return "", errors.New("笔记路径无效")
	}
	if len(encoded) > base64.StdEncoding.EncodedLen(maxImageBytes) {
		return "", errors.New("图片超过 20 MB")
	}
	content, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || len(content) > maxImageBytes {
		return "", errors.New("图片数据无效或超过 20 MB")
	}
	extension, ok := imageExtensions[http.DetectContentType(content)]
	if !ok {
		return "", errors.New("支持 PNG、JPEG、GIF 和 WebP 图片")
	}
	if err := store.root.MkdirAll("attachments", 0o755); err != nil {
		return "", err
	}
	asset := filepath.Join("attachments", strings.ToLower(rand.Text())+extension)
	if err := store.writeNew(asset, content, 0o644); err != nil {
		return "", err
	}
	return filepath.Rel(filepath.Dir(notePath), asset)
}
