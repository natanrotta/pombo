// Package db is the connector's half of the Postgres contract with the API. The
// tables belong to the API's Prisma schema (apps/api/prisma/schema.prisma);
// nothing here creates or alters them.
package db

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib" // the driver whatsmeow's store uses
	"go.mau.fi/whatsmeow/store/sqlstore"
	waLog "go.mau.fi/whatsmeow/util/log"
)

// KeySchema holds whatsmeow's own tables, apart from the API's.
const KeySchema = "whatsmeow"

const maxTxAttempts = 3

type DB struct {
	pool *pgxpool.Pool
}

func Open(ctx context.Context, databaseURL string) (*DB, error) {
	dsn, err := DSN(databaseURL, "")
	if err != nil {
		return nil, err
	}
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		return nil, err
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, err
	}
	return &DB{pool: pool}, nil
}

func (d *DB) Close() { d.pool.Close() }

func (d *DB) Ping(ctx context.Context) error { return d.pool.Ping(ctx) }

// OpenKeyStore opens whatsmeow's store in its own schema and migrates it.
func OpenKeyStore(ctx context.Context, databaseURL string, log waLog.Logger) (*sqlstore.Container, error) {
	dsn, err := DSN(databaseURL, KeySchema)
	if err != nil {
		return nil, err
	}
	conn, err := sql.Open("pgx", dsn)
	if err != nil {
		return nil, err
	}
	conn.SetMaxOpenConns(10)
	conn.SetConnMaxIdleTime(5 * time.Minute)
	if _, err := conn.ExecContext(ctx, "CREATE SCHEMA IF NOT EXISTS "+KeySchema); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("creating the key schema: %w", err)
	}
	container := sqlstore.NewWithDB(conn, "postgres", log)
	if err := container.Upgrade(ctx); err != nil {
		_ = container.Close()
		return nil, fmt.Errorf("upgrading the key schema: %w", err)
	}
	return container, nil
}

// DSN turns the API's DATABASE_URL into one pgx accepts: Prisma-only parameters
// would reach Postgres as unknown settings. The session runs in UTC because
// Prisma's columns are timestamps without time zone, in UTC by convention.
func DSN(databaseURL, schema string) (string, error) {
	parsed, err := url.Parse(databaseURL)
	if err != nil || (parsed.Scheme != "postgres" && parsed.Scheme != "postgresql") {
		// The parse error would print the URL, password included.
		return "", fmt.Errorf("DATABASE_URL is not a postgres URL")
	}
	query := parsed.Query()
	if schema == "" {
		schema = query.Get("schema")
	}
	for _, key := range []string{
		"schema", "connection_limit", "pool_timeout", "pgbouncer",
		"socket_timeout", "statement_cache_size", "sslaccept",
	} {
		query.Del(key)
	}
	if schema != "" {
		query.Set("search_path", schema)
	}
	query.Set("timezone", "UTC")
	parsed.RawQuery = query.Encode()
	return parsed.String(), nil
}

// inTx tries again after bad timing, so fn must be safe to run again: Postgres
// has undone the whole transaction. Reported as a failed save, a deadlock would
// make the session reconnect for nothing.
func (d *DB) inTx(ctx context.Context, fn func(tx pgx.Tx) error) error {
	for attempt := 1; ; attempt++ {
		err := pgx.BeginFunc(ctx, d.pool, fn)
		if !isBadTiming(err) || attempt == maxTxAttempts {
			return err
		}
	}
}

// isBadTiming reports a deadlock, or a chat that got its LID while another
// transaction created the chat of that LID: the next attempt sees both.
func isBadTiming(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) &&
		(pgErr.Code == "40P01" || pgErr.ConstraintName == "chat_device_id_jid_key")
}

// utc keeps a time out of the server's local zone: pgx writes the wall clock of
// whatever location the value carries.
func utc(t time.Time) time.Time { return t.UTC() }

// IsPermanent reports that Postgres refused the data itself (classes 22 and
// 23), so writing it again would fail the same way.
func IsPermanent(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) &&
		(strings.HasPrefix(pgErr.Code, "22") || strings.HasPrefix(pgErr.Code, "23"))
}

// nullable also removes what a text column cannot hold. Names are written by
// strangers, and one bad byte must not cost the message that came with it.
func nullable(s string) *string {
	s = strings.ReplaceAll(strings.ToValidUTF8(s, ""), "\x00", "")
	if s == "" {
		return nil
	}
	return &s
}

func nullableTime(t time.Time) *time.Time {
	if t.IsZero() {
		return nil
	}
	t = t.UTC()
	return &t
}
