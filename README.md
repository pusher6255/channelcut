# ChannelCut

데스크톱 Firefox 142 이상에서 사용하는 개인용 **ChannelCut**입니다. YouTube 계정 자체의 추천 설정을 바꾸지 않습니다. 1.0.2부터 확장 UI는 영어와 검정 테마로 고정되며 채널명과 YouTube 테마는 유지됩니다.

## 설치와 사용

1. [AMO 개발자 허브](https://addons.mozilla.org/en-US/developers/addons)에서 해당 확장의 Manage Status & Versions → 승인된 Unlisted 버전의 서명 XPI를 내려받습니다. 설치 파일은 [최신 릴리스](https://github.com/pusher6255/channelcut/releases/latest/download/blocker.xpi)에서도 받습니다. ZIP은 검토용 원본입니다.
2. Firefox에서 `about:addons` → 톱니바퀴 → 파일에서 부가 기능 설치로 XPI를 선택하고 www.youtube.com 접근을 허용합니다. 열려 있던 YouTube 탭은 새로고침합니다.
3. 홈, 검색 결과, 추천 사이드바, Shorts 카드와 피드에서 왼쪽 위 **Block channel**을 누릅니다. 피드에서는 영상과 소리를 가리고 스크롤 공간을 유지합니다. 다음 영상으로 스크롤하세요.
4. 확장 아이콘을 열고 이름·핸들·ID를 검색해 **Unblock**하면 남아 있는 카드가 복원됩니다. 재생은 직접 시작해야 할 수 있습니다.
5. 기기마다 같은 XPI를 설치하고 같은 Mozilla 계정의 Firefox 설정 → 동기화 → 부가 기능을 켭니다. 다른 기기의 변경은 Firefox Sync가 전달한 뒤 반영됩니다. 지연 시 지금 동기화를 사용합니다.

채널 ID는 대소문자를 구분하며 핸들은 URL 디코딩과 유니코드 정규화 후 비교합니다. 표시 이름만 있거나 여러 작성자가 충돌하면 버튼을 생략합니다. 일부 Shorts와 추천 카드는 작성자 링크나 확인 가능한 영상별 소유자 데이터가 없습니다. ID와 핸들의 연결 정보가 없거나 핸들이 바뀌거나 재사용되면 누락 또는 잘못된 일치가 가능하므로 팝업에서 해제 후 다시 차단하세요. YouTube의 화면 실험에 따라 지원 범위가 달라집니다.

## 개인정보와 동기화

정적 콘텐츠 스크립트는 https://www.youtube.com/* 에서만 실행합니다. 별도 API 권한은 storage 하나입니다. 개발자 서버, 분석 도구, 외부 코드와 원격 채널 조회가 없으며 데이터 수집은 none으로 선언합니다. 사용자가 차단한 채널의 식별자, 이름과 확인된 핸들은 Firefox의 storage.sync에 저장합니다. 브라우저가 계정 동기화 및 업데이트 확인을 담당합니다.

[MDN storage.sync](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/storage/sync)의 제한은 총 102,400바이트(모든 항목을 하나의 JSON으로 직렬화한 UTF-8 길이), 항목당 8,192바이트, 최대 512개입니다. 1.0.4 다음 버전부터 채널 ID·이름·핸들을 `c:<임의값>` 청크 항목(약 2KB)에 압축해 저장하므로 항목 수가 아니라 바이트가 한도입니다. 측정 결과 영문 이름 16자와 별도 핸들은 약 1,580개(30일 이내 추가분)~1,750개, 한글 이름 7자와 영문 핸들은 약 1,510~1,660개, 핸들이 이름과 같으면 약 1,780~2,200개입니다. 이름이 길수록 줄어듭니다. 가득 차면 차단 버튼과 팝업에 안내를 표시하고 카드를 유지합니다. 팝업에는 사용량(%)이 표시됩니다.

여러 기기의 동시 변경: Firefox Sync는 키 단위로 마지막 쓰기가 이깁니다. ChannelCut은 청크를 제자리에서 수정하지 않고 새 키를 쓴 뒤 이전 키를 지우므로 두 기기가 같은 키를 덮어쓰지 않습니다. 동시에 같은 청크를 바꾸면 두 사본이 모두 남고 다음 저장 때 중복을 정리합니다. 채널마다 최신 기록(차단 또는 해제 시각)이 이기며 해제 기록은 30일 동안 남아 다른 기기의 오래된 사본이 채널을 되살리지 못하게 합니다. 30일 넘게 동기화하지 않은 기기의 사본은 해제한 채널을 다시 차단할 수 있습니다. 기기 시계가 크게 틀리면 같은 채널에 대한 동시 변경의 승자가 바뀔 수 있습니다.

1.0.4 이하의 `block:<ID 또는 핸들>` 항목은 업데이트 후 자동으로 청크로 옮깁니다. 아직 업데이트하지 않은 기기가 새로 쓴 항목도 계속 읽고 옮깁니다. 다만 1.0.4 기기에는 옮겨진 채널이 보이지 않으므로 모든 기기를 업데이트하세요. 512개가 꽉 찬 상태에서만 옮기는 첫 단계에 항목 하나를 먼저 지우고 바로 다시 씁니다. Android 동기화는 지원 대상에서 제외했습니다.

## 로컬 검증

Node.js 24 최신 패치 또는 26에서 아래 명령을 실행합니다.

```sh
npm ci --ignore-scripts
npm test
npm run lint
npm run build
node scripts/update.mjs "v$(node -p 'require("./extension/manifest.json").version')"
```

extension/ 원본만 web-ext-artifacts/에 ZIP으로 묶습니다. 트랜스파일·압축 변환은 없습니다. lint는 자체 호스팅 모드입니다. DOM 테스트에서만 jsdom 합성 클릭을 허용합니다. 업데이트 테스트의 서명 파일은 구조 검사 전용 모형입니다.

실제 화면은 별도 프로필에서 `npx web-ext run -s extension`으로 실행하거나 about:debugging → 이 Firefox → 임시 부가 기능 로드에서 extension/manifest.json을 엽니다. 동일 이름의 다른 채널, 검색과 뒤로가기, 무한 스크롤, Shorts 전환, 다른 탭에서 해제, 재시작 후 동기화를 점검합니다. 임시 로드는 재시작 시 해제됩니다.

## 수동 서명

[Mozilla 개발자 허브](https://addons.mozilla.org/en-US/developers/)에서 최초 제출은 **On your own**, 이후에는 기존 확장에 새 버전을 제출합니다. 1.0.1부터 이름이 ChannelCut으로 바뀌었습니다. 기존 확장을 지우지 않고 새 버전을 설치하면 같은 ID와 차단 목록을 사용합니다. 이미 제출한 버전은 재사용하지 않습니다. 심사 중에는 승인 후 기존 버전에서 파일을 받으세요. API 사용 시 [AMO API 키](https://addons.mozilla.org/en-US/developers/addon/api/key/)의 발급자와 비밀을 각각 WEB_EXT_API_KEY와 WEB_EXT_API_SECRET 환경 변수로 안전하게 주입합니다. 키를 파일이나 로그에 남기지 않습니다.

```sh
npx web-ext sign -s extension -a web-ext-artifacts/signed --channel unlisted --approval-timeout 900000
node scripts/update.mjs "v$(node -p 'require("./extension/manifest.json").version')" web-ext-artifacts/signed
```

검사 디렉터리에는 해당 버전의 XPI 하나만 둡니다. 스크립트가 서명 파일 존재, 원본 일치, 버전 및 고정 Gecko ID를 확인하고 실제 XPI의 SHA-256으로 updates.json을 생성합니다. 서명 신뢰 여부는 정식 Firefox에서 확인합니다.

## GitHub 자동 업데이트

소스, 서명 XPI와 업데이트 목록은 모두 공개 저장소 pusher6255/channelcut에서 관리합니다. 1.0.3 이하 사용자는 기존 확장을 제거하지 않고 1.0.4 이상을 한 번 직접 설치해야 합니다. 이후 Firefox가 [업데이트 목록](https://github.com/pusher6255/channelcut/releases/latest/download/updates.json)에서 새 버전을 찾습니다. Firefox에서 자동 업데이트를 허용하세요.

- Actions secrets에는 AMO_JWT_ISSUER와 AMO_JWT_SECRET만 설정합니다. 릴리스 발행은 워크플로의 기본 GITHUB_TOKEN(해당 작업에서만 contents: write)을 사용하며 개인 GitHub 토큰이나 배포 키는 사용하지 않습니다.
- main 푸시와 풀 리퀘스트는 테스트, 경고 없는 lint, 빌드만 실행하며 시크릿을 사용하지 않습니다. 신뢰하는 관리자만 main과 릴리스 태그에 쓰도록 관리하세요.
- 새 릴리스마다 manifest 버전을 올리고 main 검증 후 해당 커밋에 일치하는 새 태그(예: v1.0.5)를 만들어 origin에 푸시합니다. 같은 버전을 개발자 허브에 수동으로 함께 제출하지 마세요.
- 태그 푸시가 lint 후 web-ext sign --channel unlisted를 실행합니다. 원본과 서명본의 일치 여부, 버전, ID, 업데이트 URL과 SHA-256을 검사한 다음 버전별 GitHub Release에 blocker.xpi와 updates.json을 올리고 익명 다운로드를 대조합니다.
- 서명 단계는 먼저 AMO API로 같은 버전의 기존 접수를 조회합니다. 이미 접수된 버전은 다시 제출하지 않고 승인을 기다린 뒤 해당 서명 파일을 내려받습니다. 태그를 옮기지 말고 Actions에서 main 브랜치로 Verify and release ChannelCut을 수동 실행하며 release_tag에 기존 태그를 입력해 재시도합니다. 확장 파일이 태그와 다르면 실행을 거부합니다.
- 심사 지연 또는 실패 시 AMO 접수 내역을 먼저 확인한 뒤 위 방법으로 재시도합니다. 실행마다 signed-package 아티팩트에 두 파일이 남습니다.

[Mozilla 업데이트 안내](https://extensionworkshop.com/documentation/manage/updating-your-extension/)
