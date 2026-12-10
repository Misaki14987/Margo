//go:build !darwin

package main

import (
	"errors"
	"os"
)

func renameNoteExclusive(root *os.Root, oldPath, newPath string) error {
	if err := root.Link(oldPath, newPath); err != nil {
		return err
	}
	if err := root.Remove(oldPath); err != nil {
		return errors.Join(err, root.Remove(newPath))
	}
	return nil
}
