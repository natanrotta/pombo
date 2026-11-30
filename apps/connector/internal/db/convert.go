package db

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

// convertBatch is how many values one transaction changes.
const convertBatch = 500

// errStillWritten stops the conversion: during the planned stop, nothing else
// changes a row.
var errStillWritten = errors.New("a row changed meanwhile: stop the API, the worker and the connector first")

// SealedValue is a stored value that is still encrypted.
type SealedValue struct {
	// Context is what it was sealed for.
	Context string
	Value   string
	// IsProtobuf is true for what WhatsApp sent, which is not text.
	IsProtobuf bool
}

// Conversion says how many sealed values a column has. The ones that could not
// be opened are in both counts, and never change.
type Conversion struct {
	Column             string
	Sealed, Unreadable int
}

// sealedColumns are all the columns that had encrypted content. Here the
// connector also reads what belongs to official devices, and only here: nothing
// else has WhatsApp's protobuf types. Credentials stay sealed, and are not here.
var sealedColumns = []struct{ table, column, context, isProtobuf string }{
	{"message", "content", "t.device_id", "false"},
	{
		"message", "raw", "t.device_id",
		"EXISTS (SELECT 1 FROM chat c WHERE c.id = t.chat_id AND c.type = 'WHATSAPP')",
	},
	{"outbox_message", "content", "t.device_id", "false"},
	{"webhook_delivery", "payload", "t.device_id", "false"},
	{"whatsapp_official_webhook_event", "payload", "'official-webhook:' || t.id", "false"},
}

// ConvertContent replaces each sealed value with what `open` returns for it, and
// only counts them without `apply`. It can run again after it stops halfway.
// Nothing else may be writing. `updated_at` does not change, because it can be
// the time of a receipt.
func (d *DB) ConvertContent(
	ctx context.Context, open func(SealedValue) (string, error), apply bool,
) ([]Conversion, error) {
	var conversions []Conversion
	for _, c := range sealedColumns {
		result := Conversion{Column: c.table + "." + c.column}
		// The names come from the list above, never from outside.
		query := fmt.Sprintf(`
			SELECT t.id, t.%[2]s, %[3]s, %[4]s FROM %[1]s t
			WHERE t.%[2]s LIKE 'v1.%%' AND t.id > $1
			ORDER BY t.id LIMIT %[5]d`, c.table, c.column, c.context, c.isProtobuf, convertBatch)
		update := fmt.Sprintf(`UPDATE %[1]s SET %[2]s = $3 WHERE id = $1 AND %[2]s = $2`, c.table, c.column)
		for last, more := "", true; more; {
			err := pgx.BeginFunc(ctx, d.pool, func(tx pgx.Tx) error {
				rows, err := tx.Query(ctx, query, last)
				if err != nil {
					return err
				}
				type found struct {
					ID string
					SealedValue
				}
				batch, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (found, error) {
					var f found
					return f, row.Scan(&f.ID, &f.Value, &f.Context, &f.IsProtobuf)
				})
				if err != nil {
					return err
				}
				more = len(batch) == convertBatch
				for _, value := range batch {
					last = value.ID
					result.Sealed++
					plain, err := open(value.SealedValue)
					if err != nil || !utf8.ValidString(plain) || strings.Contains(plain, "\x00") {
						result.Unreadable++
						continue
					}
					if !apply {
						continue
					}
					tag, err := tx.Exec(ctx, update, value.ID, value.Value, plain)
					if err != nil {
						return err
					}
					if tag.RowsAffected() == 0 {
						return errStillWritten
					}
				}
				return nil
			})
			if err != nil {
				return conversions, fmt.Errorf("converting %s: %w", result.Column, err)
			}
		}
		conversions = append(conversions, result)
	}
	return conversions, nil
}
