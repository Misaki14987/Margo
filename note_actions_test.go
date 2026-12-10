package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type noteActions interface {
	Today(id string) (Note, error)
	BlogDraft(id string) (Note, error)
	Rename(id, name, revision, newName string) (Note, error)
	Trash(id, name, revision string) error
}

func testActions(t *testing.T) (*vault, noteActions) {
	t.Helper()
	store := openTestVault(t)
	actions, ok := any(&NotesService{store: store}).(noteActions)
	if !ok {
		t.Fatal("notes service lacks day, draft, rename or trash actions")
	}
	return store, actions
}

func TestTodayReopensCalendarFileWithoutOverwriting(t *testing.T) {
	store, actions := testActions(t)
	note, err := actions.Today(store.id)
	if err != nil || note.Path != time.Now().Format(time.DateOnly)+".md" {
		t.Fatalf("today: %+v, %v", note, err)
	}
	if err := store.root.WriteFile(note.Path, []byte("原有记录"), 0644); err != nil {
		t.Fatal(err)
	}
	reopened, err := actions.Today(store.id)
	if err != nil || reopened.Path != note.Path || reopened.Markdown != "原有记录" {
		t.Fatalf("reopen: %+v, %v", reopened, err)
	}
}

func TestBlogDraftWritesPostsFrontmatter(t *testing.T) {
	store, actions := testActions(t)
	draft, err := actions.BlogDraft(store.id)
	if err != nil {
		t.Fatal(err)
	}
	content, err := store.root.ReadFile(draft.Path)
	want := "---\ntitle: \"\"\npubDate: " + time.Now().Format(time.DateOnly) + "\ndraft: true\nauthor: M1saK1\nkind: article\ndescription: \"\"\ntags: []\n---\n"
	if err != nil || string(content) != want || draft.Markdown != want {
		t.Fatalf("draft: %q, %v", content, err)
	}
}

func TestRenamePreservesDirectoryBytesAndCollisions(t *testing.T) {
	store, actions := testActions(t)
	if err := store.root.Mkdir("专题", 0755); err != nil {
		t.Fatal(err)
	}
	const name = "专题/random.md"
	const body = "# 原文\n\n![图片](../attachments/img.png)"
	if err := store.root.WriteFile(name, []byte(body), 0644); err != nil {
		t.Fatal(err)
	}
	if err := store.root.WriteFile("专题/碰撞.md", []byte("保留"), 0644); err != nil {
		t.Fatal(err)
	}
	note, _, err := store.read(name)
	if err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{"../逃逸.md", "子目录/跳出.md", ".隐藏.md", "", "碰撞.md"} {
		if _, err := actions.Rename(store.id, name, note.Revision, bad); err == nil {
			t.Errorf("accepted %q", bad)
		}
	}
	if _, err := actions.Rename(store.id, name, "old revision", "未保存"); err == nil {
		t.Fatal("accepted stale rename")
	}
	renamed, err := actions.Rename(store.id, name, note.Revision, "山野笔记")
	if err != nil || renamed.Path != "专题/山野笔记.md" || renamed.Markdown != body {
		t.Fatalf("rename: %+v, %v", renamed, err)
	}
	if _, err := store.root.Stat(name); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("original path exists: %v", err)
	}
	if b, err := store.root.ReadFile("专题/碰撞.md"); err != nil || string(b) != "保留" {
		t.Fatalf("collision target changed: %q, %v", b, err)
	}
	if current, err := actions.Rename(store.id, renamed.Path, renamed.Revision, filepath.Base(renamed.Path)); err != nil || current.Path != renamed.Path {
		t.Fatalf("same name: %+v, %v", current, err)
	}
}

func TestTrashRejectsStaleEdits(t *testing.T) {
	store, actions := testActions(t)
	note, err := store.create()
	if err != nil {
		t.Fatal(err)
	}
	if err := store.root.WriteFile(note.Path, []byte("external"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := actions.Trash(store.id, note.Path, note.Revision); err == nil || !strings.Contains(err.Error(), "修改") {
		t.Fatalf("conflict: %v", err)
	}
	if _, err := store.root.Stat(note.Path); err != nil {
		t.Fatal(err)
	}
}
