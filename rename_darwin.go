package main

import (
	"os"
	"path/filepath"

	"golang.org/x/sys/unix"
)

func renameNoteExclusive(root *os.Root, oldPath, newPath string) error {
	parent, err := root.Open(filepath.Dir(oldPath))
	if err != nil {
		return err
	}
	defer parent.Close()
	fd := int(parent.Fd())
	return unix.RenameatxNp(fd, filepath.Base(oldPath), fd, filepath.Base(newPath), unix.RENAME_EXCL)
}
