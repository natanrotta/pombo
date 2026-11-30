package db

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

// lockKey is the same for every connector, and the same the Baileys gateway
// used: an old API with its own sockets and a connector can never run together.
const lockKey int64 = 483_279_687_279

const (
	// A restarted Postgres forgets the lock at once, and a check fails right then:
	// the heartbeat is how long two owners could overlap. On a slow or cut network
	// the check waits instead, so a short failure does not drop every number. The
	// two together stay below the 30 s of lockSettings.
	lockHeartbeat = 5 * time.Second
	lockTimeout   = 15 * time.Second
	// lockSettings makes Postgres notice within about 30 s that the owner's
	// network is gone, and free the lock. Its default can take hours, and no
	// connector could start until then.
	lockSettings = `
		SET tcp_keepalives_idle = 15;
		SET tcp_keepalives_interval = 5;
		SET tcp_keepalives_count = 3`
)

// ErrLocked means another connector owns the sessions.
var ErrLocked = errors.New("another instance holds the session lock")

// Lock is the single-owner guarantee. Two processes on the same keys corrupt
// the Signal state and fight over the connection, so it is taken before any
// socket opens, on a connection of its own: a pooled one would drop it silently.
type Lock struct {
	conn *pgx.Conn
	lost chan struct{}
	stop context.CancelFunc
	done chan struct{}
}

// AcquireLock takes the lock, waiting up to `wait` for another owner to leave.
// After a network failure, Postgres needs some time to notice that the previous
// connection is gone (see lockSettings).
func AcquireLock(ctx context.Context, databaseURL string, wait time.Duration) (*Lock, error) {
	dsn, err := DSN(databaseURL, "")
	if err != nil {
		return nil, err
	}
	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		return nil, err
	}
	_, err = conn.Exec(ctx, lockSettings)
	if err == nil {
		err = tryLock(ctx, conn, time.Now().Add(wait))
	}
	if err != nil {
		_ = conn.Close(context.WithoutCancel(ctx))
		return nil, err
	}

	watchCtx, stop := context.WithCancel(context.Background())
	lock := &Lock{conn: conn, lost: make(chan struct{}), stop: stop, done: make(chan struct{})}
	go lock.watch(watchCtx)
	return lock, nil
}

func tryLock(ctx context.Context, conn *pgx.Conn, deadline time.Time) error {
	for {
		var acquired bool
		err := conn.QueryRow(ctx, "SELECT pg_try_advisory_lock($1)", lockKey).Scan(&acquired)
		if err != nil || acquired {
			return err
		}
		if !time.Now().Before(deadline) {
			return ErrLocked
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(time.Second):
		}
	}
}

// Lost is closed when the lock can no longer be trusted. The process must exit:
// another instance may already have taken it.
func (l *Lock) Lost() <-chan struct{} { return l.lost }

func (l *Lock) watch(ctx context.Context) {
	defer close(l.done)
	ticker := time.NewTicker(lockHeartbeat)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			pingCtx, cancel := context.WithTimeout(ctx, lockTimeout)
			err := l.conn.Ping(pingCtx)
			cancel()
			if ctx.Err() != nil {
				return
			}
			if err != nil {
				close(l.lost)
				return
			}
		}
	}
}

// Release frees the lock. Call it only after every socket is closed.
func (l *Lock) Release(ctx context.Context) {
	l.stop()
	<-l.done
	_ = l.conn.Close(ctx)
}
