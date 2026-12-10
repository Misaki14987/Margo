package main

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/png"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func openTestVault(t *testing.T) *vault {
	t.Helper()
	store, err := openVault(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.root.Close() })
	return store
}

func TestVaultEditsAndExternalChanges(t *testing.T) {
	store := openTestVault(t)
	if err := store.root.Mkdir("专题", 0o755); err != nil {
		t.Fatal(err)
	}
	const name = "专题/示例.md"
	const original = "---\ntitle: 文档\n---\n# Example\n\nhello\n"
	if err := store.root.WriteFile(name, []byte(original), 0o640); err != nil {
		t.Fatal(err)
	}
	notes, err := store.list()
	if err != nil || len(notes) != 1 || notes[0].Path != name || notes[0].Markdown != original {
		t.Fatalf("list: %+v, %v", notes, err)
	}
	saved, err := store.save(name, notes[0].Revision, original+"edited\n")
	if err != nil || saved.Revision == notes[0].Revision {
		t.Fatalf("save: %+v, %v", saved, err)
	}
	if err := store.root.WriteFile(name, []byte("external edit\n"), 0o640); err != nil {
		t.Fatal(err)
	}
	if _, err := store.save(name, saved.Revision, "stale edit"); err == nil {
		t.Fatal("stale edit was accepted")
	}
	content, err := store.root.ReadFile(name)
	if err != nil || string(content) != "external edit\n" {
		t.Fatalf("external content: %q, %v", content, err)
	}
}

func TestVaultImageProtocol(t *testing.T) {
	store := openTestVault(t)
	if err := store.root.Mkdir("nested", 0o755); err != nil {
		t.Fatal(err)
	}
	note, err := store.create()
	if err != nil {
		t.Fatal(err)
	}
	if err := store.root.Rename(note.Path, "nested/note.md"); err != nil {
		t.Fatal(err)
	}
	var picture bytes.Buffer
	if err := png.Encode(&picture, image.NewRGBA(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	asset, err := store.upload("nested/note.md", base64.StdEncoding.EncodeToString(picture.Bytes()))
	if err != nil || filepath.Dir(asset) != "../attachments" {
		t.Fatalf("upload: %q, %v", asset, err)
	}
	outside := filepath.Join(t.TempDir(), "private.png")
	if err := os.WriteFile(outside, picture.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := store.root.Symlink(outside, "escape.png"); err != nil {
		t.Fatal(err)
	}
	service := &NotesService{store: store}
	for _, test := range []struct {
		path string
		code int
	}{
		{asset[2:], 200}, {"/escape.png", 404}, {"/%2e%2e/private.png", 404},
		{"/nested/note.md", 404},
	} {
		request := httptest.NewRequest("GET", "note-image://localhost/"+store.id+test.path, nil)
		response := httptest.NewRecorder()
		service.serveImage(response, request)
		if response.Code != test.code {
			t.Errorf("%s: got %d, want %d", test.path, response.Code, test.code)
		}
		if test.code == 200 && (!bytes.Equal(response.Body.Bytes(), picture.Bytes()) || response.Header().Get("Content-Type") != "image/png") {
			t.Error("image bytes or MIME type changed")
		}
	}
}
