---
title: "原來可以這麼寫：部署血淚史"
date: "2026-12-05"
tags:
  - job
---

最近工作上要在好幾台 Linux 機器上架一套 Drupal。從入口的負載平衡和 VIP 換手，到後面的資料庫複製、Drupal 部署跟共用上傳目錄，都要一段一段接起來。現在回頭想想，還是把當時怎麼設、怎麼測的過程記一下。

這篇就當作是我自己的工作筆記。有點隨便請大家不要太介意

這次設定這些東西的時候，我也有用 AI 幫忙查資料、看設定。

<!-- truncate -->

拿到分配好的 VIP 後，我先把 LB 1 的 Keepalived 和 Nginx 裝好，再去設定 LB 2。等兩台都準備好，才一起測 VIP 換手。入口這關處理完，再往後接 MySQL、Drupal 和 NFS。文中的 IP、網域、網卡和路徑都換成了示意值。

## 先把 LB 1 裝好

Keepalived 是 Linux 上做高可用的工具。我自己的理解是，它會用 VRRP 決定哪台機器持有 VIP（虛擬 IP）。平常 VIP 在其中一台上，如果那台掛了，另一台就會把這個 IP 接過去。

我先在 LB 1 安裝 Keepalived 和 Nginx。Keepalived 負責 VIP，Nginx 負責把請求分給後面的 Web 主機。

```bash
sudo apt update
sudo apt install keepalived nginx
```

先在 LB 1 的 `/etc/keepalived/keepalived.conf` 把角色設成 `MASTER`，平常由它持有 VIP。下面是 VRRP 單播的設定範例。 [Keepalived 設定文件](https://www.keepalived.org/documentation/keepalived-conf/)

```conf
vrrp_instance WEB_VIP {
    state MASTER
    interface ens18
    virtual_router_id 51
    priority 200
    advert_int 1

    unicast_src_ip 192.0.2.11
    unicast_peer {
        192.0.2.12
    }
    virtual_ipaddress {
        192.0.2.10/24 dev ens18
    }
}
```

接著設定同一台的 Nginx。我把兩台預定給 Drupal 用的 Web 主機放進同一個 upstream。這裡用 `least_conn`，有新請求進來時會優先分給目前連線數較少的 Web。HTTPS 則在 LB 上處理。 [Nginx upstream 文件](https://nginx.org/en/docs/http/ngx_http_upstream_module.html)

```nginx
upstream drupal_web {
    least_conn;
    server 192.0.2.21:80 max_fails=3 fail_timeout=30s;
    server 192.0.2.22:80 max_fails=3 fail_timeout=30s;
}

server {
    listen 443 ssl;
    server_name portal.example.com;
    ssl_certificate /etc/nginx/tls/fullchain.pem;
    ssl_certificate_key /etc/nginx/tls/privkey.pem;

    location / {
        proxy_pass http://drupal_web;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

我把這份設定放到 `/etc/nginx/conf.d/drupal.conf`。放好憑證後，跑 `sudo nginx -t && sudo systemctl reload nginx`，再用 `sudo systemctl enable --now keepalived` 啟動 Keepalived。

## LB 1 設好，再接著設 LB 2

輪到 LB 2，我一樣裝 Keepalived 和 Nginx。Nginx 沿用 LB 1 的 upstream 和站台設定，憑證也要放好。Keepalived 則沿用同一個 VIP 和 `virtual_router_id`，把單播來源和對端 IP 對調，將 `state` 設成 `BACKUP`，`priority` 設成 `100`。兩台之間要能互通 VRRP（IP 協定 112），網路也要允許 VIP 換手。LB 2 的設定放好之後，我也先檢查並重新載入 Nginx，再啟動 Keepalived。

## 兩台都裝好之後，再測 VIP

我會先用 `ip -br addr` 確認 VIP 在 LB 1，再確認現場的 Keepalived 健康檢查有把 Nginx 納入。接著停掉持有 VIP 那台的 Nginx，到兩台機器上確認 VIP 有沒有移到 LB 2，測完再把 Nginx 開回來。等 Drupal 也裝好，再從站台網址走一次完整的請求。

## 接下來是 MySQL Primary 和 Replica

入口這邊有了，接下來我先把 Drupal 要用的資料庫準備好。平常是 Primary 接 Drupal 的讀寫，Replica 在後面跟著複製。

兩台 DB 都先設定 MySQL APT repository，選 MySQL 8.4 LTS，再執行 `sudo apt update && sudo apt install mysql-server`。以下是新建環境的做法。在兩台的 MySQL 設定檔加入這幾項。

```ini
[mysqld]
server-id=1
log_bin=mysql-bin
gtid_mode=ON
enforce_gtid_consistency=ON
```

Replica 的 `server-id` 改成 `2`，再加上 `relay_log=relay-bin`。兩台的 `bind-address` 各自填資料庫網路的 IP，改完用 `sudo systemctl restart mysql` 套用。Primary 的 3306 只開給需要連線的 Web 和 Replica，複製帳號也只允許從 Replica 的 IP 登入。

```sql
CREATE USER 'repl'@'192.0.2.32' IDENTIFIED BY '<REPL_PASSWORD>' REQUIRE SSL;
GRANT REPLICATION SLAVE ON *.* TO 'repl'@'192.0.2.32';
```

如果 Primary 已有資料，我會先把含 GTID 資訊的一致性備份還原到乾淨的 Replica，也會確認 Primary 還留著從備份點接續所需的 binlog。還原完再把 Replica 設成唯讀，並設定複製來源。下面的來源名稱要能解析到 Primary，也要和它的 TLS 憑證名稱相符。

```sql
SET PERSIST super_read_only = ON;

CHANGE REPLICATION SOURCE TO
    SOURCE_HOST = 'db-primary.example.com',
    SOURCE_USER = 'repl',
    SOURCE_PASSWORD = '<REPL_PASSWORD>',
    SOURCE_SSL = 1,
    SOURCE_SSL_CA = '/etc/mysql/tls/ca.pem',
    SOURCE_SSL_VERIFY_SERVER_CERT = 1,
    SOURCE_AUTO_POSITION = 1;

START REPLICA;
SHOW REPLICA STATUS\G
```

`SOURCE_AUTO_POSITION` 會用 GTID 從 Replica 已執行的交易接著同步，省下手動填 binlog 檔名和位置的步驟。我會先看 `Replica_IO_Running` 和 `Replica_SQL_Running` 是否都是 `Yes`，再看複製延遲和最近的錯誤。最後在測試環境從 Primary 寫一筆資料，到 Replica 查一次。 [MySQL GTID 文件](https://dev.mysql.com/doc/refman/8.4/en/replication-gtids-auto-positioning.html)

這裡用的是非同步複製。Primary 出問題時，還要確認 Replica 同步到哪裡、隔離舊 Primary，再提升 Replica 並更新 Drupal 的資料庫連線。Keepalived 自動換手的是網站入口。

## 資料庫準備好，再把 Drupal 跑起來

接著在兩台 Web 部署同一版 Drupal，資料庫連線都指向 Primary 和 Replica，並把兩台 LB 設成 Drupal 信任的反向代理，讓 Drupal 認得原始請求用的是 HTTPS。我會先分別確認兩台 Web 都能連上 MySQL、開出頁面，再從 VIP 對應的網址進站。

做到這裡，兩台 Web 都能接請求了。但如果我在 Web 1 上傳一張圖，下一次請求被分到 Web 2，它要去哪裡拿那張圖？這就是最後要掛 NFS 的原因。

## 最後，讓兩台 Drupal 共用上傳目錄

我要共用的是 Drupal 的 `web/sites/default/files`。這樣不管上傳請求落到哪台，另一台也能從同一個目錄讀到檔案。

先在 Ubuntu 的 NFS Server 安裝套件和建立目錄。這裡假設兩台 Web 的 PHP 都跑在 `www-data`，先用 `id www-data` 確認三台機器上的 UID、GID 一致。

```bash
sudo apt update
sudo apt install nfs-kernel-server
sudo install -d -o www-data -g www-data -m 0755 /srv/nfs/drupal-files
```

在 Server 的 `/etc/exports` 加一行，只開放給兩台 Web。

```conf
/srv/nfs/drupal-files 192.0.2.21(rw,sync,no_subtree_check) 192.0.2.22(rw,sync,no_subtree_check)
```

接著執行 `sudo systemctl enable --now nfs-kernel-server`、`sudo exportfs -ra`，再用 `sudo exportfs -v` 確認匯出設定。如果有防火牆，NFSv4 的 TCP 2049 要允許這兩台 Web 連進來。

輪到兩台 Web，各自安裝 NFS Client。原本的上傳目錄如果已有檔案，要先備份並搬到共享目錄，因為掛載會把原來的檔案遮住。

```bash
sudo apt update
sudo apt install nfs-common
sudo mkdir -p /var/www/drupal/web/sites/default/files
```

在兩台 Web 的 `/etc/fstab` 都加上這行，開機時就會掛載。

```fstab
192.0.2.31:/srv/nfs/drupal-files /var/www/drupal/web/sites/default/files nfs vers=4,_netdev 0 0
```

用 `sudo mount /var/www/drupal/web/sites/default/files` 掛上去，再用 `findmnt /var/www/drupal/web/sites/default/files` 確認來源。我會用 `sudo -u www-data` 在 Web 1 建一個測試檔，再到 Web 2 用同一個帳號讀它。這一步順手就能驗證兩邊看到同一個目錄，也驗到了 PHP 帳號的權限。 [Ubuntu NFS 安裝筆記](https://documentation.ubuntu.com/server/how-to/networking/install-nfs/)

全部接起來後，我會從站台網址上傳一張圖，確認另一台 Web 也讀得到，再切一次 VIP，用同一個網址重開那張圖。前面是拆開測每一段，這一次才是從使用者點進來，一路走完我剛設好的東西。

最後寫一下 Backup Script 和 Cron Job, 完成這整個環境設定。

> 小君曰：下次看看是不是能不能導入 Ansible 讓我比較方便 囧
