// Package web holds the built web app.
package web

import (
	"embed"
	"io/fs"
)

// dist/app is made by "npm run build". The folder itself is in the repository so
// that the server also compiles without it.
//
//go:embed all:dist
var dist embed.FS

// App returns the files of the built web app.
func App() (fs.FS, error) { return fs.Sub(dist, "dist/app") }
