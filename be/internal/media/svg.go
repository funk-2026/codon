package media

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"regexp"
	"strings"
	"time"

	"codon-backend/internal/models"
)

// LooksLikeSVG reports whether the bytes are an SVG document (optionally after an XML prolog or comments).
func LooksLikeSVG(data []byte) bool {
	head := strings.ToLower(string(data[:min(len(data), 1024)]))
	return strings.Contains(head, "<svg")
}

var (
	svgScript     = regexp.MustCompile(`(?i)<\s*script|<\s*foreignobject|<\s*iframe|<\s*embed|<\s*object`)
	svgHandler    = regexp.MustCompile(`(?i)\son[a-z]+\s*=`)
	svgJavascript = regexp.MustCompile(`(?i)javascript:|data:text/html`)
	svgExternal   = regexp.MustCompile(`(?i)(xlink:)?href\s*=\s*["']\s*(https?:|//)`)
	svgEntity     = regexp.MustCompile(`(?i)<!entity|<!doctype`)
)

// SafeSVG rejects SVGs that could run code or fetch anything: scripts, event handlers, embedded HTML, external
// references and XML entities. An icon only needs shapes and paths.
func SafeSVG(data []byte) bool {
	if len(data) == 0 || len(data) > MaxSVGBytes || !LooksLikeSVG(data) || bytes.IndexByte(data, 0) >= 0 {
		return false
	}
	return !svgScript.Match(data) && !svgHandler.Match(data) && !svgJavascript.Match(data) && !svgExternal.Match(data) && !svgEntity.Match(data)
}

// processSVG stores a checked SVG icon as-is: the same file serves as display and thumbnail.
func (s *Service) processSVG(ctx context.Context, a *models.MediaAsset, data []byte) (*models.MediaAsset, error) {
	if !SafeSVG(data) {
		return nil, reject(s, ctx, a, "unsafe_svg", "this SVG can't be used: keep it to shapes and paths (no scripts, links or embedded content)")
	}
	sum := sha256.Sum256(data)
	now := time.Now()
	updates := map[string]interface{}{
		"status": models.MediaReady, "mime": "image/svg+xml", "bytes": int64(len(data)), "sha256": hex.EncodeToString(sum[:]),
		"width": 512, "height": 512, "display_key": a.StorageKey, "thumb_key": a.StorageKey, "ready_at": now, "reject_reason": "",
	}
	if err := s.DB.WithContext(ctx).Model(a).Updates(updates).Error; err != nil {
		return nil, err
	}
	return a, nil
}
