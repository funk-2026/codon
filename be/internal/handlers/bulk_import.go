package handlers

import (
	"path"
	"strings"

	"codon-backend/internal/media"
	"codon-backend/internal/models"
	"codon-backend/internal/services"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// bulkOptions are the CR6 additions shared by the Pulse and Flashcard uploads: the scope chosen in the upload screen
// and an optional ZIP of images (the same ZIP as a QBank upload, images referenced from the CSV by file name).
type bulkOptions struct {
	Scope     *services.ImportScope `json:"scope"`
	BundleKey string                `json:"bundle_key"`
}

// inScope: no scope sent means every subject (older app versions).
func (o bulkOptions) inScope(subject, chapter uuid.UUID) bool {
	return o.Scope == nil || !o.Scope.Valid() || o.Scope.Contains(subject, chapter)
}

// bundleImages resolves image file names from the uploaded ZIP into media assets, once per name.
type bundleImages struct {
	c       *gin.Context
	svc     *media.Service
	owner   *models.User
	purpose string
	files   map[string][]byte
	done    map[string]uuid.UUID
}

func newBundleImages(c *gin.Context, db *gorm.DB, owner *models.User, key, purpose string) (*bundleImages, string) {
	b := &bundleImages{c: c, svc: media.NewService(db), owner: owner, purpose: purpose, files: map[string][]byte{}, done: map[string]uuid.UUID{}}
	if key == "" {
		return b, ""
	}
	if !strings.Contains(key, "/"+owner.ID.String()+"/") && owner.Role != models.RoleAdmin {
		return nil, "that ZIP was not uploaded by you"
	}
	files, err := services.ReadBundleImages(c.Request.Context(), key)
	if err != nil {
		return nil, err.Error()
	}
	b.files = files
	return b, ""
}

// has reports whether the ZIP carries this file (checked before anything is stored).
func (b *bundleImages) has(name string) bool {
	_, ok := b.files[strings.ToLower(path.Base(strings.TrimSpace(name)))]
	return ok
}

// id stores the named image (first use only) and returns its media id, or a reason it can't be used.
func (b *bundleImages) id(name string) (*uuid.UUID, string) {
	key := strings.ToLower(path.Base(strings.TrimSpace(name)))
	if id, ok := b.done[key]; ok {
		return &id, ""
	}
	data, ok := b.files[key]
	if !ok {
		return nil, "image " + name + " is not in the ZIP"
	}
	if err := b.svc.IngestValidate(data); err != nil {
		return nil, "image " + name + " can't be used (JPEG, PNG or WebP only)"
	}
	id, err := b.svc.IngestCreateFor(b.c.Request.Context(), b.owner.ID, b.purpose, name, data)
	if err != nil {
		return nil, "image " + name + " could not be saved"
	}
	b.done[key] = id
	return &id, ""
}
