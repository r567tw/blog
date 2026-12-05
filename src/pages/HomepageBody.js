import React from "react";
import styles from "./index.module.css";

export default function HomepageBody() {
  return (
    <main className={styles.homeBody}>
      <div className={styles.aboutAnimate}>
        <span>Hi, 我是 r567tw，一名喜歡分享的台東囝仔！</span>
      </div>
      {/* 這裡可以放原本的 about 內容或其他自我介紹 */}
      <div className={styles.aboutContent}>
        <img
          src="/images/about.webp"
          alt="about"
          style={{ maxWidth: 320, borderRadius: 12 }}
        />
        <div>
          <p>
            一名台東囝仔、深耕 PHP／Laravel 多年的軟體工程師，也曾任 Python 與 Golang 工程師，樂於分享台東旅遊、軟體工程與生活經驗。
          </p>
          <ul>
            <li>興趣：閱讀、騎腳踏車 / 旅行、看棒球</li>
            <li>人生願景：務實的工程師、好父親＆好丈夫（目前根本沒對象 😂）</li>
          </ul>
          {/* Threads 帳號資訊 */}
          <div style={{ marginTop: "12px", textAlign: "left" }}>
            <div style={{ marginBottom: "4px" }}></div>
            <div
              style={{
                color: "#222",
                fontWeight: 600,
                fontSize: "1.08rem",
                textDecoration: "none",
              }}
            >
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
