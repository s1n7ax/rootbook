// Package backup writes everything in Rootbook to one export file, and loads
// such a file. An export file is a ZIP with rootbook.json and the photos.
package backup

import (
	"archive/zip"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"time"

	"github.com/s1n7ax/rootbook/internal/model"
	"github.com/s1n7ax/rootbook/internal/store"
)

const (
	format      = "rootbook"
	version     = 2 // 1 is from before there were properties
	recordsFile = "rootbook.json"
	photoDir    = "photos/"
	// maxRecords keeps a broken file from filling the memory.
	maxRecords = 256 << 20
)

type document struct {
	Format     string         `json:"format"`
	Version    int            `json:"version"`
	ExportedAt string         `json:"exportedAt"`
	Records    []model.Record `json:"records"`
}

// Write writes an export file. Nothing is written when it fails to start, so
// the caller can still answer with an error.
func Write(ctx context.Context, s *store.Store, w io.Writer) error {
	records, err := s.All(ctx)
	if err != nil {
		return err
	}
	for i, r := range records {
		records[i].Seq = 0
		if r.Collection == model.Photos {
			if _, err := os.Stat(s.PhotoPath(r.ID)); err != nil {
				return fmt.Errorf("find photo %s: %w", r.ID, err)
			}
		}
	}
	z := zip.NewWriter(w)
	f, err := z.Create(recordsFile)
	if err != nil {
		return err
	}
	enc := json.NewEncoder(f)
	enc.SetIndent("", "\t")
	doc := document{Format: format, Version: version, ExportedAt: time.Now().UTC().Format(time.RFC3339), Records: records}
	if err := enc.Encode(doc); err != nil {
		return err
	}
	for _, r := range records {
		if r.Collection == model.Photos {
			if err := addPhoto(z, s, r.ID); err != nil {
				return fmt.Errorf("add photo %s: %w", r.ID, err)
			}
		}
	}
	return z.Close()
}

func addPhoto(z *zip.Writer, s *store.Store, id string) error {
	in, err := os.Open(s.PhotoPath(id))
	if err != nil {
		return err
	}
	defer in.Close()
	// Pictures are compressed already.
	out, err := z.CreateHeader(&zip.FileHeader{Name: photoDir + id, Method: zip.Store})
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	return err
}

// Load loads an export file, all of it or nothing, and returns how many records
// it held. Records with the same id are replaced, and other records stay. It
// fails with a model.RefusedError when the file is not a valid export.
func Load(ctx context.Context, s *store.Store, path string) (int, error) {
	z, err := zip.OpenReader(path)
	if err != nil {
		return 0, model.Refuse("This is not a Rootbook export file.")
	}
	defer z.Close()
	doc, err := readRecords(&z.Reader)
	if err != nil {
		return 0, err
	}
	var added []string
	for _, r := range doc.Records {
		if r.Collection != model.Photos {
			continue
		}
		isNew, err := loadPhoto(s, &z.Reader, r.ID)
		if err != nil {
			s.RemovePhotos(added)
			return 0, err
		}
		if isNew {
			added = append(added, r.ID)
		}
	}
	if err := s.Load(ctx, doc.Records, doc.Version < version); err != nil {
		s.RemovePhotos(added)
		return 0, err
	}
	return len(doc.Records), nil
}

func readRecords(z *zip.Reader) (document, error) {
	var doc document
	f, err := z.Open(recordsFile)
	if err != nil {
		return doc, model.Refuse("This is not a Rootbook export file.")
	}
	defer f.Close()
	if err := json.NewDecoder(io.LimitReader(f, maxRecords)).Decode(&doc); err != nil || doc.Format != format {
		return doc, model.Refuse("This is not a Rootbook export file.")
	}
	if doc.Version > version {
		return doc, model.Refuse("This export file was made by a newer version of Rootbook. Update the app first.")
	}
	return doc, nil
}

func loadPhoto(s *store.Store, z *zip.Reader, id string) (bool, error) {
	f, err := z.Open(photoDir + id)
	if err != nil {
		return false, model.Refuse("The export file is incomplete: a photo is missing in it.")
	}
	defer f.Close()
	if info, err := f.Stat(); err != nil || info.Size() > store.MaxPhoto {
		return false, model.Refuse("A photo in the export file is too large.")
	}
	return s.SavePhoto(id, f)
}
