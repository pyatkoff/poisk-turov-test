"""Install only the pinned UI files from Search3 #5807 using the public gateway."""
import base64
import io
import os
from pathlib import Path
import re
import subprocess
import tarfile
import zipfile

import search3_public_ui_5799 as predecessor
from search3_public_ui_5799 import REMOTE, previous
from search3_public_anex_5386 import check_main
from search3_root_gateway_inspect import (
    AGE_RECOVERY_ISSUE, AGE_RECOVERY_OPERATION, AGE_RECOVERY_PREFIX, readiness_event,
)

root = previous.root
api = root.api
need = root.need
SOURCE = 'bfc97456d1771c7bb1225978320d9c8e6808ae05'
TREE = 'b84a84d6995d016b9e5e13e49370e2ab912c79dc'
RELEASE = 'f22c99f1a7227c304bf98403b6c19fb8ecdbc3a7'
BASE = '77ab1db29b9d610e01459719731de2c766ee4129'
BUILD = 53076351155
BROWSER = 53076351145
ARTIFACT = 18376172108
ARCHIVE = '9d3c99569f47379f0a572d53f18bd85b25bc8f298171b7b6c2d6e6213f415ea8'
TAR_SHA256 = '1142080992754ec5130ac23e07e0cd79e60e7940a1e025217fc76101e55c9c3a'
PREDECESSOR_RUN = 52877954862
OFFER = 'public-search3-ui-5807-v1'
INVERSE = 'public-search3-ui-5807-v1-rollback'
APPLY_COMMAND = '/update-search3-ui-5807'
UNDO_COMMAND = '/rollback-search3-ui-5807'
JOB = 'search3-ui-5807-public-install'
CONTRACT_JOB = 'search3-ui-5807-public-contracts'


PREDECESSOR_CONTROL = '30f17eb521092341bd4b0d38d224892deca3c9fb'
CONTROL_PARENT = '083fe703f2ba62e09efc668eb4c718bfe0cfcdba'
UI_BASE = '44f24167878bdff81856ca42ca12c7e5fcca8aca'
FAILED_CONTROL = 'a810850a0cfebe4e2fdbe37e46c2c88c62eb8567'
FAILED_RUN = 52636268499
FAILED_JOB = 162886674923
FAILED_RECEIPT = 18194055930
FAILED_ZIP = '10f9c6dd9258f45cd09bf47457d09f02bfb08c13d7d0424685c58c08e62ca2ed'
FAILED_COMMENT = 8203256314
FAILED_TREE = 'c51d2b1e91e1712907fe753b3f924587bc977544'
FAILED_SOURCE = '4bb3a1cd2a610cd8e75abf65fc93e2f93fba4c06'
FAILED_BUILD = 52631913283
FAILED_BROWSER = 52631913136
FAILED_ARTIFACT = 18192231105
FAILED_ARCHIVE = 'd955fa27e1de37ade0307cfeb6ddbdbe942ee4bd646abff15eefd536563c1252'
FAILED_TAR = 'a742a648bdd22af029ed711d351474eef66b83ce167d417131cd3f49d39bd878'
FAILED_CONFIG = '4879c589eea56eed197e645f192a65fc77bb6d1b26da3bc6857c5337969b12f1'


def asset(size, digest):
    return {'state': 'present', 'mode': '0644', 'size': size, 'sha256': digest}


# Switch in pinned order and undo in reverse. Keep the entire installed graph pinned.
# Preserve installed thumbnails and the index. Dependencies switch before their consumers.
# Add thumbnails before their index. Keep earlier tabs' renderers in place.
# Install the PHP entry last so all its dependencies are available.
NEW = (
    'visual-search/hotel-0016389a50c143f118d49222c06d810e-64.webp',
    'visual-search/hotel-0016389a50c143f118d49222c06d810e-128.webp',
    'visual-search/hotel-02bfba28abb16fa33550b9a2c0e99a80-64.webp',
    'visual-search/hotel-02bfba28abb16fa33550b9a2c0e99a80-128.webp',
    'visual-search/hotel-077b8cf7fe3f882da85f3a652ab42acf-64.webp',
    'visual-search/hotel-077b8cf7fe3f882da85f3a652ab42acf-128.webp',
    'visual-search/hotel-09f77121b959e4d53effe4cb2fa758f4-64.webp',
    'visual-search/hotel-09f77121b959e4d53effe4cb2fa758f4-128.webp',
    'visual-search/hotel-1d28116b063e671d2b7762accdb4835e-64.webp',
    'visual-search/hotel-1d28116b063e671d2b7762accdb4835e-128.webp',
    'visual-search/hotel-1d52b8c1297b1cf22b41f22e23494d53-64.webp',
    'visual-search/hotel-1d52b8c1297b1cf22b41f22e23494d53-128.webp',
    'visual-search/hotel-216c92889fa2ef8f1e563ecef9b8f423-64.webp',
    'visual-search/hotel-216c92889fa2ef8f1e563ecef9b8f423-128.webp',
    'visual-search/hotel-53384d9e72b9cef91a4301c7a981db6b-64.webp',
    'visual-search/hotel-53384d9e72b9cef91a4301c7a981db6b-128.webp',
    'visual-search/hotel-558cc788138dcbba2e955a683e41e467-64.webp',
    'visual-search/hotel-558cc788138dcbba2e955a683e41e467-128.webp',
    'visual-search/hotel-5a66da544babde4f584175f461e168f3-64.webp',
    'visual-search/hotel-5a66da544babde4f584175f461e168f3-128.webp',
    'visual-search/hotel-5d51f05b0c498d7d2e6e33f49db54315-64.webp',
    'visual-search/hotel-5d51f05b0c498d7d2e6e33f49db54315-128.webp',
    'visual-search/hotel-6567c8d3f7a536c2220883064c15d0f7-64.webp',
    'visual-search/hotel-6567c8d3f7a536c2220883064c15d0f7-128.webp',
    'visual-search/hotel-68723f1418315542906709998a017015-64.webp',
    'visual-search/hotel-68723f1418315542906709998a017015-128.webp',
    'visual-search/hotel-76df281832df741e577fad938262c50d-64.webp',
    'visual-search/hotel-76df281832df741e577fad938262c50d-128.webp',
    'visual-search/hotel-94593567d173a1f208eb522233dea6c9-64.webp',
    'visual-search/hotel-94593567d173a1f208eb522233dea6c9-128.webp',
    'visual-search/hotel-97a7a57e2e237353ec23c39436485098-64.webp',
    'visual-search/hotel-97a7a57e2e237353ec23c39436485098-128.webp',
    'visual-search/hotel-9dec836a3be5443ae725944fc901ac96-64.webp',
    'visual-search/hotel-9dec836a3be5443ae725944fc901ac96-128.webp',
    'visual-search/hotel-9e0f2db38da938013562c5b5e472bb25-64.webp',
    'visual-search/hotel-9e0f2db38da938013562c5b5e472bb25-128.webp',
    'visual-search/hotel-9e3bf0b70aaa8f82f670b4ce9e5125ee-64.webp',
    'visual-search/hotel-9e3bf0b70aaa8f82f670b4ce9e5125ee-128.webp',
    'visual-search/hotel-bd316c3c4455db42f2a77b77500be084-64.webp',
    'visual-search/hotel-bd316c3c4455db42f2a77b77500be084-128.webp',
    'visual-search/hotel-d1aae5def6f4f45d680ffb3386262930-64.webp',
    'visual-search/hotel-d1aae5def6f4f45d680ffb3386262930-128.webp',
    'visual-search/hotel-f23d1057f18c4557cee352b9c30c1b2a-64.webp',
    'visual-search/hotel-f23d1057f18c4557cee352b9c30c1b2a-128.webp',
    'visual-search/hotel-fd5545c41d0aac106fe93dce47cd10bd-64.webp',
    'visual-search/hotel-fd5545c41d0aac106fe93dce47cd10bd-128.webp',
    'visual-search/hotel-suggestions-v1.json',
    'visual-search/hotel-suggestions-v1.php',
    'visual-search/tour-view-v4.js',
    'visual-search/result-view-v5.js',
    'visual-search/result-styles-v2.js',
    'visual-search/entry-bootstrap-v1.js',
    'visual-search/public-profiles-v1.js',
    'visual-search/public-calendar-receipt-v1.js',
)
LIVE = (
    'search3-local-db-provider-v1.js',
    'visual-search/entry-app-v1.js',
    'visual-search/entry-bootstrap-v1.js',
    'visual-search/entry-styles-v1.css',
    'visual-search/public-app-v1.js',
    'visual-search/public-bootstrap-v1.js',
    'visual-search/public-calendar-receipt-v1.js',
    'visual-search/public-data-v1.js',
    'visual-search/public-profiles-v1.js',
    'visual-search/result-styles-v2.js',
)
BEFORE = {**predecessor.BEFORE, **predecessor.AFTER, **{k: {'state': 'absent'} for k in NEW}}
AFTER = {
    'visual-search/hotel-0016389a50c143f118d49222c06d810e-64.webp': asset(1690,
        'aa1b6e530bf3f0673ae63f33da1b90b5262e920d6df3dc72589e7bdd0e32c2de'),
    'visual-search/hotel-0016389a50c143f118d49222c06d810e-128.webp': asset(5852,
        'f348ab0813bde5bb122fcbac7adc53b5d89d57d78d2c10573028e6f3817d1b97'),
    'visual-search/hotel-02bfba28abb16fa33550b9a2c0e99a80-64.webp': asset(1026,
        'ad48132286becaa5c954345618a9f8556f655cac6612759c9aa26c38618223d4'),
    'visual-search/hotel-02bfba28abb16fa33550b9a2c0e99a80-128.webp': asset(3278,
        '14ddc75d345f030b13c2a4e6a9fe3b9c5334229246d32b87322baea529d09813'),
    'visual-search/hotel-077b8cf7fe3f882da85f3a652ab42acf-64.webp': asset(780,
        'a6637f54f9df784571fce078f9d145fa7008ef3e9c960c5108f498853ee93cc2'),
    'visual-search/hotel-077b8cf7fe3f882da85f3a652ab42acf-128.webp': asset(2574,
        'a063fde14fcb8e3d3cd62bdb16014f3415d57c9210666efb3fb5a801fca758a6'),
    'visual-search/hotel-09f77121b959e4d53effe4cb2fa758f4-64.webp': asset(1310,
        'e81311f2261b432ff949041100268475bbad8406da7e59d33cbf804406e88964'),
    'visual-search/hotel-09f77121b959e4d53effe4cb2fa758f4-128.webp': asset(4394,
        'c0e801f53a4f6855cc030c04191153b416a5efb8e204e8ef43db3e55cefb6a65'),
    'visual-search/hotel-1d28116b063e671d2b7762accdb4835e-64.webp': asset(1658,
        'c7dce324aec69c2299cd894298a20473c010ba261982d088b9c55819dc51b236'),
    'visual-search/hotel-1d28116b063e671d2b7762accdb4835e-128.webp': asset(5092,
        'd5fdb4a14929dcaeefe3de24a48e048eeda0049820ef2e793cb0fbe91ab56075'),
    'visual-search/hotel-1d52b8c1297b1cf22b41f22e23494d53-64.webp': asset(1348,
        '73f0c352e18ac1a57c0722c31400a38e796b933125e7be9c2273b49d55e9730f'),
    'visual-search/hotel-1d52b8c1297b1cf22b41f22e23494d53-128.webp': asset(4172,
        'd14991e7fe599f2c2b6fb0482dd88196839c6cc4e66bb8509566281efc222a9f'),
    'visual-search/hotel-216c92889fa2ef8f1e563ecef9b8f423-64.webp': asset(836,
        '463ab49e76c17e20239dfd345f27149643bd6ccc4e6d8d4e0640c9d62201a349'),
    'visual-search/hotel-216c92889fa2ef8f1e563ecef9b8f423-128.webp': asset(2766,
        '6705522faf3479e100ea54f1a5d4b5fec44a8e41ca2e5d02a55a9398dcb2b5c1'),
    'visual-search/hotel-53384d9e72b9cef91a4301c7a981db6b-64.webp': asset(1382,
        '26ef8cbc54a169152e04b4ff6049549e02c70a7d0775e2b316bd53ee1662581d'),
    'visual-search/hotel-53384d9e72b9cef91a4301c7a981db6b-128.webp': asset(4176,
        'e3b1a76b8af7e191144e6227e6a03d687e7c556c7e4b623ac9609f89fb6a0cfd'),
    'visual-search/hotel-558cc788138dcbba2e955a683e41e467-64.webp': asset(1708,
        'd2402d630d5f523d0866bf435349ff4896be8e9fa62d5e8bce1f826944bb58b0'),
    'visual-search/hotel-558cc788138dcbba2e955a683e41e467-128.webp': asset(5688,
        '308d2a1fbf0356415e07e51405e5fd239388c5ac06929ccb69bf3c134b1bbd08'),
    'visual-search/hotel-5a66da544babde4f584175f461e168f3-64.webp': asset(1298,
        '475aa51e11e9113f16041472e635ca42c62c098e62fb5aad9f695eec75960452'),
    'visual-search/hotel-5a66da544babde4f584175f461e168f3-128.webp': asset(3994,
        'd78ebc5aed789e65e09ad244adfa5a7a749b19a7a5b2cc5cacde858e4ae84209'),
    'visual-search/hotel-5d51f05b0c498d7d2e6e33f49db54315-64.webp': asset(1328,
        'e3b144f28743599dc58c1955037e814d78db28d7e545d5bd7509f727f5e62b6f'),
    'visual-search/hotel-5d51f05b0c498d7d2e6e33f49db54315-128.webp': asset(4288,
        '68d4287b4ff2532e2e0d2713e43deb057f8ed3097f1dbc46def61be787eb0020'),
    'visual-search/hotel-6567c8d3f7a536c2220883064c15d0f7-64.webp': asset(1560,
        'a73736f506058bcbb94cc5dae0e96b8cfd95dfa38d54204e357bf3c218e5e836'),
    'visual-search/hotel-6567c8d3f7a536c2220883064c15d0f7-128.webp': asset(5118,
        '220d015173a45bb01afef8d6c519b664842db3c4f7f05a8e2eea3ab64860b344'),
    'visual-search/hotel-68723f1418315542906709998a017015-64.webp': asset(1324,
        '754792ff13e2b72c1e3a99ed1b838051da589070d89ee6b0069778462caf7dc4'),
    'visual-search/hotel-68723f1418315542906709998a017015-128.webp': asset(4042,
        '35e83a13c7d17e71f5cf65ce4fd12aeec5652a2975701b0a4d5b5f75246223da'),
    'visual-search/hotel-76df281832df741e577fad938262c50d-64.webp': asset(1070,
        '9de7c3020ad6223ed56203e2a24ea9ffe9df577c4e49fdba8c0d6d5b32767b51'),
    'visual-search/hotel-76df281832df741e577fad938262c50d-128.webp': asset(3506,
        '1ff717a12641f88245c7048d54db7c970a746fa6858daacc85dc39ce44066211'),
    'visual-search/hotel-94593567d173a1f208eb522233dea6c9-64.webp': asset(1042,
        '8746b478462f42c4b4c70e1ed53501bba0fe564f4c93e4f55ace942123cc8a70'),
    'visual-search/hotel-94593567d173a1f208eb522233dea6c9-128.webp': asset(3526,
        '734507487c358517158c1ca3f7789fced06bf361a41573002c3be317dceeda2d'),
    'visual-search/hotel-97a7a57e2e237353ec23c39436485098-64.webp': asset(1278,
        'c2576e96fdfdb9625a177ed8ecfe9b490e7a7591f57849563a6e9153668714ac'),
    'visual-search/hotel-97a7a57e2e237353ec23c39436485098-128.webp': asset(3984,
        'fcead2654d4ef04ba3efa9fd034dc8df67538e1fe4ea329d988bec56a222f5f8'),
    'visual-search/hotel-9dec836a3be5443ae725944fc901ac96-64.webp': asset(1232,
        '3b705d72b03bd2c2d0a22a3c9b93cfa1938827a3597e0c9373a09c612978a93e'),
    'visual-search/hotel-9dec836a3be5443ae725944fc901ac96-128.webp': asset(4082,
        '7b2af739d24a11adb46996e704b41d3719b53a5414d1bfe8683028a8745aea67'),
    'visual-search/hotel-9e0f2db38da938013562c5b5e472bb25-64.webp': asset(738,
        '0222ae2dde0c33a185d7318f0554426960c08e8f342dcd8b9f58fdf6a8d58c52'),
    'visual-search/hotel-9e0f2db38da938013562c5b5e472bb25-128.webp': asset(2298,
        '445f7d4228987a213134a99f67d0cdae72b924c441fa7fa97552b3526d925cdc'),
    'visual-search/hotel-9e3bf0b70aaa8f82f670b4ce9e5125ee-64.webp': asset(1490,
        '8bf596191d38d55efc9a7cd2767ee45ec31a0c60b7470ad5d12b543c53f6ade3'),
    'visual-search/hotel-9e3bf0b70aaa8f82f670b4ce9e5125ee-128.webp': asset(5264,
        'd8ac94d7cc5df9481fce7d83e1fb59fd20a122155ee6763353e4df0b848128e9'),
    'visual-search/hotel-bd316c3c4455db42f2a77b77500be084-64.webp': asset(1612,
        '84a698a904613e96a917196eebabc22c333c56ee6346ddecc41b1b221d7c6069'),
    'visual-search/hotel-bd316c3c4455db42f2a77b77500be084-128.webp': asset(5750,
        'c86ed94d1448cb8ba5067dfa163b132d81ce1718a008d8ae662d678282db52e0'),
    'visual-search/hotel-d1aae5def6f4f45d680ffb3386262930-64.webp': asset(1224,
        'cbbb2319259c6625007848c1b0a4800a2f004a7bccc39a0ab3dcc072bb0c2def'),
    'visual-search/hotel-d1aae5def6f4f45d680ffb3386262930-128.webp': asset(3732,
        '6062a166574d09d006d77c33829b1d4f6b6feb0f8d3ddbcc3b6fe5c955175936'),
    'visual-search/hotel-f23d1057f18c4557cee352b9c30c1b2a-64.webp': asset(1144,
        'dbe290ba70e776168f217144beafa0d07209b1414b75f2ae4a06c405877e2c21'),
    'visual-search/hotel-f23d1057f18c4557cee352b9c30c1b2a-128.webp': asset(3676,
        '429371c982f7edb4623448ea9090cbdd80dfd41e6cb5ad6d37d184afafa6276e'),
    'visual-search/hotel-fd5545c41d0aac106fe93dce47cd10bd-64.webp': asset(1200,
        '31e17ee125a3a111005b26795f7f2587d1b36213ef056daee7950ed18f38f55f'),
    'visual-search/hotel-fd5545c41d0aac106fe93dce47cd10bd-128.webp': asset(4160,
        'e2c57575212ba9351907ffe0f1f1e6ad69511da77e3907dfd34880e787d532e8'),
    'visual-search/hotel-suggestions-v1.json': asset(2760,
        '7c5acb07cfdcca4af851569884e02f4aaea56e4451c5af1e7c63b550e64d304d'),
    'visual-search/hotel-suggestions-v1.php': asset(7583,
        'fa745e3b908447c655f6cc0c79741b28efeea9dc12d9e7211e40090e27c79624'),
    'visual-search/tour-view-v4.js': asset(145374,
        '4a9217b2d140b378e32869c9c75aecb5279fbd81129634bed57686aac00b9f54'),
    'visual-search/result-view-v5.js': asset(176247,
        '30026fd0c2a7c1dc9d5777f170b1d63cd5b5738d7649737fc7951b071c93f1bf'),
    'visual-search/result-styles-v2.js': asset(83893,
        '092cdb621f6360b26e3b4a0395fa6b3ddac0a3df79d213be55fd1152346ba533'),
    'visual-search/entry-bootstrap-v1.js': asset(9259,
        '0ed1c09e3f89eb2464b7c0c1cde7e7a2ab8072ee8e3fdcffc9d30680809efce5'),
    'visual-search/public-profiles-v1.js': asset(19880,
        '4b70c7a652b113dfe1999df0b930a46c81fa54ca10e6f57e6481b0da43cd1e44'),
    'visual-search/public-calendar-receipt-v1.js': asset(10096,
        'd66d74134e345d547fdef643c12b33778ecabc7e553a576f066ebcdca3c89afc'),
    'visual-search/styles.css': asset(258724,
        'd1fad7f9bbec35194f9f6c4d8b1781a63d5bfb7678c44f1153dd4f40d8acdf7f'),
    'visual-search/initial-form-v1.css': asset(25270,
        'fe60f2df4edcd8e625cd1a2a5c59eba2a91252035a3629ce846e9164d28a9acb'),
    'visual-search/home-mobile-v1.css': asset(947,
        '014884354fc09b80d234a6eb2da8c52d01043bcfe0dbfde0840eaafa0b9298f4'),
    'visual-search/home-form-v1.css': asset(59105,
        'eef3a532f1c0bd38e1cab7b4980976a49b457ca94d4ff8d7f320fcb54baa0862'),
    'search3-local-db-provider-v1.js': asset(6076,
        '1cf55d28bc76f70ca0d92f0bd580e02417777ea712e64a6fe877b01764997967'),
    'visual-search/public-config-v1.js': asset(9572,
        '766c7cb602cd7d9218f640355990b46e49384c567eae430952f0e5a9343dfc6c'),
    'visual-search/public-bootstrap-v1.js': asset(11663,
        '9016a1a43a57d4df103bba044429ca36ce269ebe7aff944f43fe5c3050688f26'),
    'prototype-search/data.js': asset(143586,
        '49f42ad14532ef4233fd5e1edbea71763fe91161e3945fa59ef68aa9b8172f33'),
    'visual-search/hotel-details-v1.js': asset(24322,
        '33f49bf09839f732c46433ee3dfb16b7d50e080df7681b1b0028b114783c4265'),
    'visual-search/app.js': asset(383578,
        'fde8701f51d125cb79c70cafb5f0d755b908212704a72dd40f86af469f1c72ed'),
    'visual-search/public-contact-v1.js': asset(551,
        'cc3a9d66772865d16af6803f60627354d2b7e629c8228715c7fec782b30d4cc9'),
    'visual-search/home-data-v1.js': asset(24076,
        'aa4e60df729c1275fcd57b5866860b36452bd8de8f6686b030c39d9c170cd251'),
    'visual-search/home-form-v1.js': asset(86794,
        '88213bd5fce59b9c147c9a47cba618f2579357df825900ad6169816dccfffcc1'),
    'visual-search/public-data-v1.js': asset(84391,
        '60567146090fe4aa6089af812b91e8013c43eecde63b6c12879679d806c87bc9'),
    'visual-search/public-app-v1.js': asset(274077,
        'f49c8d71e92b143516c5a602dcc35fd109ae746d7814eeaae2486be275281c8e'),
    'visual-search/entry-app-v1.js': asset(131265,
        'dc3c1756370b3897b22b1400f9fecc19bcb375dbedbf061b8c916f9159ece4ce'),
    'visual-search/entry-styles-v1.css': asset(70984,
        '11774dfad5f3dbf95b246eb635dbeaf99ed9b79dd569853ec178b35e93da4e4d'),
    'visual-search/entry-v1.php': asset(66844,
        'd8e50b26ddd807a6e7d8759bceb5343cad132ddd6ae8f3d9bf916ae3b9d2e1da'),
}
EXPECTED = {
    'visual-search/hotel-0016389a50c143f118d49222c06d810e-64.webp': (1690, 'aa1b6e530bf3f0673ae63f33da1b90b5262e920d6df3dc72589e7bdd0e32c2de'),
    'visual-search/hotel-0016389a50c143f118d49222c06d810e-128.webp': (5852, 'f348ab0813bde5bb122fcbac7adc53b5d89d57d78d2c10573028e6f3817d1b97'),
    'visual-search/hotel-02bfba28abb16fa33550b9a2c0e99a80-64.webp': (1026, 'ad48132286becaa5c954345618a9f8556f655cac6612759c9aa26c38618223d4'),
    'visual-search/hotel-02bfba28abb16fa33550b9a2c0e99a80-128.webp': (3278, '14ddc75d345f030b13c2a4e6a9fe3b9c5334229246d32b87322baea529d09813'),
    'visual-search/hotel-077b8cf7fe3f882da85f3a652ab42acf-64.webp': (780, 'a6637f54f9df784571fce078f9d145fa7008ef3e9c960c5108f498853ee93cc2'),
    'visual-search/hotel-077b8cf7fe3f882da85f3a652ab42acf-128.webp': (2574, 'a063fde14fcb8e3d3cd62bdb16014f3415d57c9210666efb3fb5a801fca758a6'),
    'visual-search/hotel-09f77121b959e4d53effe4cb2fa758f4-64.webp': (1310, 'e81311f2261b432ff949041100268475bbad8406da7e59d33cbf804406e88964'),
    'visual-search/hotel-09f77121b959e4d53effe4cb2fa758f4-128.webp': (4394, 'c0e801f53a4f6855cc030c04191153b416a5efb8e204e8ef43db3e55cefb6a65'),
    'visual-search/hotel-1d28116b063e671d2b7762accdb4835e-64.webp': (1658, 'c7dce324aec69c2299cd894298a20473c010ba261982d088b9c55819dc51b236'),
    'visual-search/hotel-1d28116b063e671d2b7762accdb4835e-128.webp': (5092, 'd5fdb4a14929dcaeefe3de24a48e048eeda0049820ef2e793cb0fbe91ab56075'),
    'visual-search/hotel-1d52b8c1297b1cf22b41f22e23494d53-64.webp': (1348, '73f0c352e18ac1a57c0722c31400a38e796b933125e7be9c2273b49d55e9730f'),
    'visual-search/hotel-1d52b8c1297b1cf22b41f22e23494d53-128.webp': (4172, 'd14991e7fe599f2c2b6fb0482dd88196839c6cc4e66bb8509566281efc222a9f'),
    'visual-search/hotel-216c92889fa2ef8f1e563ecef9b8f423-64.webp': (836, '463ab49e76c17e20239dfd345f27149643bd6ccc4e6d8d4e0640c9d62201a349'),
    'visual-search/hotel-216c92889fa2ef8f1e563ecef9b8f423-128.webp': (2766, '6705522faf3479e100ea54f1a5d4b5fec44a8e41ca2e5d02a55a9398dcb2b5c1'),
    'visual-search/hotel-53384d9e72b9cef91a4301c7a981db6b-64.webp': (1382, '26ef8cbc54a169152e04b4ff6049549e02c70a7d0775e2b316bd53ee1662581d'),
    'visual-search/hotel-53384d9e72b9cef91a4301c7a981db6b-128.webp': (4176, 'e3b1a76b8af7e191144e6227e6a03d687e7c556c7e4b623ac9609f89fb6a0cfd'),
    'visual-search/hotel-558cc788138dcbba2e955a683e41e467-64.webp': (1708, 'd2402d630d5f523d0866bf435349ff4896be8e9fa62d5e8bce1f826944bb58b0'),
    'visual-search/hotel-558cc788138dcbba2e955a683e41e467-128.webp': (5688, '308d2a1fbf0356415e07e51405e5fd239388c5ac06929ccb69bf3c134b1bbd08'),
    'visual-search/hotel-5a66da544babde4f584175f461e168f3-64.webp': (1298, '475aa51e11e9113f16041472e635ca42c62c098e62fb5aad9f695eec75960452'),
    'visual-search/hotel-5a66da544babde4f584175f461e168f3-128.webp': (3994, 'd78ebc5aed789e65e09ad244adfa5a7a749b19a7a5b2cc5cacde858e4ae84209'),
    'visual-search/hotel-5d51f05b0c498d7d2e6e33f49db54315-64.webp': (1328, 'e3b144f28743599dc58c1955037e814d78db28d7e545d5bd7509f727f5e62b6f'),
    'visual-search/hotel-5d51f05b0c498d7d2e6e33f49db54315-128.webp': (4288, '68d4287b4ff2532e2e0d2713e43deb057f8ed3097f1dbc46def61be787eb0020'),
    'visual-search/hotel-6567c8d3f7a536c2220883064c15d0f7-64.webp': (1560, 'a73736f506058bcbb94cc5dae0e96b8cfd95dfa38d54204e357bf3c218e5e836'),
    'visual-search/hotel-6567c8d3f7a536c2220883064c15d0f7-128.webp': (5118, '220d015173a45bb01afef8d6c519b664842db3c4f7f05a8e2eea3ab64860b344'),
    'visual-search/hotel-68723f1418315542906709998a017015-64.webp': (1324, '754792ff13e2b72c1e3a99ed1b838051da589070d89ee6b0069778462caf7dc4'),
    'visual-search/hotel-68723f1418315542906709998a017015-128.webp': (4042, '35e83a13c7d17e71f5cf65ce4fd12aeec5652a2975701b0a4d5b5f75246223da'),
    'visual-search/hotel-76df281832df741e577fad938262c50d-64.webp': (1070, '9de7c3020ad6223ed56203e2a24ea9ffe9df577c4e49fdba8c0d6d5b32767b51'),
    'visual-search/hotel-76df281832df741e577fad938262c50d-128.webp': (3506, '1ff717a12641f88245c7048d54db7c970a746fa6858daacc85dc39ce44066211'),
    'visual-search/hotel-94593567d173a1f208eb522233dea6c9-64.webp': (1042, '8746b478462f42c4b4c70e1ed53501bba0fe564f4c93e4f55ace942123cc8a70'),
    'visual-search/hotel-94593567d173a1f208eb522233dea6c9-128.webp': (3526, '734507487c358517158c1ca3f7789fced06bf361a41573002c3be317dceeda2d'),
    'visual-search/hotel-97a7a57e2e237353ec23c39436485098-64.webp': (1278, 'c2576e96fdfdb9625a177ed8ecfe9b490e7a7591f57849563a6e9153668714ac'),
    'visual-search/hotel-97a7a57e2e237353ec23c39436485098-128.webp': (3984, 'fcead2654d4ef04ba3efa9fd034dc8df67538e1fe4ea329d988bec56a222f5f8'),
    'visual-search/hotel-9dec836a3be5443ae725944fc901ac96-64.webp': (1232, '3b705d72b03bd2c2d0a22a3c9b93cfa1938827a3597e0c9373a09c612978a93e'),
    'visual-search/hotel-9dec836a3be5443ae725944fc901ac96-128.webp': (4082, '7b2af739d24a11adb46996e704b41d3719b53a5414d1bfe8683028a8745aea67'),
    'visual-search/hotel-9e0f2db38da938013562c5b5e472bb25-64.webp': (738, '0222ae2dde0c33a185d7318f0554426960c08e8f342dcd8b9f58fdf6a8d58c52'),
    'visual-search/hotel-9e0f2db38da938013562c5b5e472bb25-128.webp': (2298, '445f7d4228987a213134a99f67d0cdae72b924c441fa7fa97552b3526d925cdc'),
    'visual-search/hotel-9e3bf0b70aaa8f82f670b4ce9e5125ee-64.webp': (1490, '8bf596191d38d55efc9a7cd2767ee45ec31a0c60b7470ad5d12b543c53f6ade3'),
    'visual-search/hotel-9e3bf0b70aaa8f82f670b4ce9e5125ee-128.webp': (5264, 'd8ac94d7cc5df9481fce7d83e1fb59fd20a122155ee6763353e4df0b848128e9'),
    'visual-search/hotel-bd316c3c4455db42f2a77b77500be084-64.webp': (1612, '84a698a904613e96a917196eebabc22c333c56ee6346ddecc41b1b221d7c6069'),
    'visual-search/hotel-bd316c3c4455db42f2a77b77500be084-128.webp': (5750, 'c86ed94d1448cb8ba5067dfa163b132d81ce1718a008d8ae662d678282db52e0'),
    'visual-search/hotel-d1aae5def6f4f45d680ffb3386262930-64.webp': (1224, 'cbbb2319259c6625007848c1b0a4800a2f004a7bccc39a0ab3dcc072bb0c2def'),
    'visual-search/hotel-d1aae5def6f4f45d680ffb3386262930-128.webp': (3732, '6062a166574d09d006d77c33829b1d4f6b6feb0f8d3ddbcc3b6fe5c955175936'),
    'visual-search/hotel-f23d1057f18c4557cee352b9c30c1b2a-64.webp': (1144, 'dbe290ba70e776168f217144beafa0d07209b1414b75f2ae4a06c405877e2c21'),
    'visual-search/hotel-f23d1057f18c4557cee352b9c30c1b2a-128.webp': (3676, '429371c982f7edb4623448ea9090cbdd80dfd41e6cb5ad6d37d184afafa6276e'),
    'visual-search/hotel-fd5545c41d0aac106fe93dce47cd10bd-64.webp': (1200, '31e17ee125a3a111005b26795f7f2587d1b36213ef056daee7950ed18f38f55f'),
    'visual-search/hotel-fd5545c41d0aac106fe93dce47cd10bd-128.webp': (4160, 'e2c57575212ba9351907ffe0f1f1e6ad69511da77e3907dfd34880e787d532e8'),
    'visual-search/hotel-suggestions-v1.json': (2760, '7c5acb07cfdcca4af851569884e02f4aaea56e4451c5af1e7c63b550e64d304d'),
    'visual-search/hotel-suggestions-v1.php': (7583, 'fa745e3b908447c655f6cc0c79741b28efeea9dc12d9e7211e40090e27c79624'),
    'visual-search/tour-view-v4.js': (145374, '4a9217b2d140b378e32869c9c75aecb5279fbd81129634bed57686aac00b9f54'),
    'visual-search/result-view-v5.js': (176247, '30026fd0c2a7c1dc9d5777f170b1d63cd5b5738d7649737fc7951b071c93f1bf'),
    'visual-search/result-styles-v2.js': (83893, '092cdb621f6360b26e3b4a0395fa6b3ddac0a3df79d213be55fd1152346ba533'),
    'visual-search/entry-bootstrap-v1.js': (9259, '0ed1c09e3f89eb2464b7c0c1cde7e7a2ab8072ee8e3fdcffc9d30680809efce5'),
    'visual-search/public-profiles-v1.js': (19880, '4b70c7a652b113dfe1999df0b930a46c81fa54ca10e6f57e6481b0da43cd1e44'),
    'visual-search/public-calendar-receipt-v1.js': (10096, 'd66d74134e345d547fdef643c12b33778ecabc7e553a576f066ebcdca3c89afc'),
    'visual-search/styles.css': (258724, 'd1fad7f9bbec35194f9f6c4d8b1781a63d5bfb7678c44f1153dd4f40d8acdf7f'),
    'visual-search/initial-form-v1.css': (25270, 'fe60f2df4edcd8e625cd1a2a5c59eba2a91252035a3629ce846e9164d28a9acb'),
    'visual-search/home-mobile-v1.css': (947, '014884354fc09b80d234a6eb2da8c52d01043bcfe0dbfde0840eaafa0b9298f4'),
    'visual-search/home-form-v1.css': (59105, 'eef3a532f1c0bd38e1cab7b4980976a49b457ca94d4ff8d7f320fcb54baa0862'),
    'search3-local-db-provider-v1.js': (6076, '1cf55d28bc76f70ca0d92f0bd580e02417777ea712e64a6fe877b01764997967'),
    'visual-search/public-config-v1.js': (9572, '766c7cb602cd7d9218f640355990b46e49384c567eae430952f0e5a9343dfc6c'),
    'visual-search/public-bootstrap-v1.js': (11663, '9016a1a43a57d4df103bba044429ca36ce269ebe7aff944f43fe5c3050688f26'),
    'prototype-search/data.js': (143586, '49f42ad14532ef4233fd5e1edbea71763fe91161e3945fa59ef68aa9b8172f33'),
    'visual-search/hotel-details-v1.js': (24322, '33f49bf09839f732c46433ee3dfb16b7d50e080df7681b1b0028b114783c4265'),
    'visual-search/app.js': (383578, 'fde8701f51d125cb79c70cafb5f0d755b908212704a72dd40f86af469f1c72ed'),
    'visual-search/public-contact-v1.js': (551, 'cc3a9d66772865d16af6803f60627354d2b7e629c8228715c7fec782b30d4cc9'),
    'visual-search/home-data-v1.js': (24076, 'aa4e60df729c1275fcd57b5866860b36452bd8de8f6686b030c39d9c170cd251'),
    'visual-search/home-form-v1.js': (86794, '88213bd5fce59b9c147c9a47cba618f2579357df825900ad6169816dccfffcc1'),
    'visual-search/public-data-v1.js': (84391, '60567146090fe4aa6089af812b91e8013c43eecde63b6c12879679d806c87bc9'),
    'visual-search/public-app-v1.js': (274077, 'f49c8d71e92b143516c5a602dcc35fd109ae746d7814eeaae2486be275281c8e'),
    'visual-search/entry-app-v1.js': (131265, 'dc3c1756370b3897b22b1400f9fecc19bcb375dbedbf061b8c916f9159ece4ce'),
    'visual-search/entry-styles-v1.css': (70984, '11774dfad5f3dbf95b246eb635dbeaf99ed9b79dd569853ec178b35e93da4e4d'),
    'visual-search/entry-v1.php': (66844, 'd8e50b26ddd807a6e7d8759bceb5343cad132ddd6ae8f3d9bf916ae3b9d2e1da'),
}
GUARDS = tuple(sorted((set(predecessor.GUARDS) | set(BEFORE)) - set(AFTER)))


def ui_history():
    current = predecessor
    releases = []
    for expected in (5799, 5797, 5795, 5793, 5791, 5789, 5787, 5785, 5783, 5781, 5779, 5777, 5773, 5771, 5765, 5763, 5760, 5755, 5686):
        need(current.__name__ == f'search3_public_ui_{expected}', 'ui_history')
        releases.append(current)
        current = current.predecessor
    return tuple(releases)


def check_distinct_release():
    predecessor.check_distinct_release()
    earlier = ui_history()
    need(BASE == predecessor.RELEASE == '77ab1db29b9d610e01459719731de2c766ee4129'
         and CONTROL_PARENT == '083fe703f2ba62e09efc668eb4c718bfe0cfcdba' and PREDECESSOR_RUN == 52877954862
         and PREDECESSOR_CONTROL == '30f17eb521092341bd4b0d38d224892deca3c9fb'
         and SOURCE not in (FAILED_SOURCE, UI_BASE, BASE) and RELEASE not in (UI_BASE, FAILED_SOURCE, BASE, SOURCE)
         and TREE != FAILED_TREE and all(SOURCE not in (p.SOURCE, p.RELEASE) and TREE != p.TREE
             and RELEASE not in (p.SOURCE, p.RELEASE) for p in earlier), 'distinct_source')
    need(ARTIFACT != FAILED_ARTIFACT and ARCHIVE != FAILED_ARCHIVE and TAR_SHA256 != FAILED_TAR
         and PREDECESSOR_RUN not in (FAILED_RUN, BUILD, BROWSER)
         and all(PREDECESSOR_RUN != p.PREDECESSOR_RUN for p in earlier)
         and BUILD != BROWSER and {BUILD, BROWSER}.isdisjoint({FAILED_BUILD, FAILED_BROWSER})
         and all(ARTIFACT != p.ARTIFACT and ARCHIVE != p.ARCHIVE and TAR_SHA256 != p.TAR_SHA256
                 and {BUILD, BROWSER}.isdisjoint({p.BUILD, p.BROWSER}) for p in earlier), 'distinct_artifact')
    need(tuple(AFTER) == NEW + ('visual-search/styles.css', 'visual-search/initial-form-v1.css', 'visual-search/home-mobile-v1.css', 'visual-search/home-form-v1.css', 'search3-local-db-provider-v1.js', 'visual-search/public-config-v1.js', 'visual-search/public-bootstrap-v1.js', 'prototype-search/data.js', 'visual-search/hotel-details-v1.js', 'visual-search/app.js', 'visual-search/public-contact-v1.js', 'visual-search/home-data-v1.js', 'visual-search/home-form-v1.js', 'visual-search/public-data-v1.js', 'visual-search/public-app-v1.js', 'visual-search/entry-app-v1.js', 'visual-search/entry-styles-v1.css', 'visual-search/entry-v1.php')
         and len(BEFORE) == 107 and len(NEW) == 54
         and BEFORE == {**predecessor.BEFORE, **predecessor.AFTER, **{k: {'state': 'absent'} for k in NEW}}
         and set(NEW).isdisjoint({*predecessor.BEFORE, *predecessor.AFTER, *predecessor.GUARDS})
         and set(LIVE).issubset(AFTER)
         and all(row['state'] == ('absent' if k in NEW else 'present') for k, row in BEFORE.items())
         and BEFORE['visual-search/public-config-v1.js']['sha256'] != FAILED_CONFIG
         and tuple(EXPECTED) == tuple(AFTER) and set(AFTER) <= set(BEFORE)
         and all(name in GUARDS for name in (
            '_preview/search3-anex-candidate/api-anex-search3-preview.php',
            '_preview/search3-anex-candidate/app/integrations/anex-additional-prices-client.php',
            '_preview/search3-anex-candidate/app/integrations/anex-initial-week-gate.php',
            '_preview/search3-anex-candidate/app/integrations/anex-package-quote-client.php',
            '_preview/search3-anex-candidate/app/integrations/anex-package-quote-handoff.php',
            '_preview/search3-anex-candidate/app/integrations/anex-package-quote-runtime.php',
            '_preview/search3-anex-candidate/app/integrations/operator-fuel-rule-evidence.php',
            '_preview/search3-anex-candidate/app/integrations/operator-fuel-rule-store.php',
            '_preview/search3-anex-candidate/app/integrations/search3-messenger-handoff.php',
            '_preview/search3-anex-candidate/app/integrations/tourvisor-interactive-client.php',
            '_preview/search3-anex-candidate/app/integrations/tourvisor-operator-fuel-passive-intake.php',
            '_preview/search3-anex-candidate/app/integrations/tourvisor-operator-fuel-retained-intake.php',
            '_preview/search3-anex-candidate/app/integrations/tourvisor-preview-gateway.php',
            '_preview/search3-anex-candidate/app/integrations/tourvisor-selected-tour-handoff.php',
            '_preview/search3-local-candidate/data/anytour-canonical-catalog-v1.php',
            '_preview/search3-local-candidate/data/anytour-destination-catalog-v1.php',
            '_preview/search3-local-candidate/data/anytour-hotel-stay-catalog-v2.php',
            '_preview/search3-local-candidate/data/anytour-offer-scope-index-v1.php',
            '_preview/search3-local-candidate/data/anytour-offer-store-read-v2.php',
            '_preview/search3-local-candidate/data/anytour-provider-identity-bridge-v1.php',
            '_preview/search3-local-candidate/data/anytour-search-meal-catalog-v1.php',
            '_preview/search3-local-candidate/data/anytour-search-scope-v1.php',
            '_preview/search3-local-candidate/data/anytour-stay-catalog-v1.php',
            '_preview/search3-local-candidate/data/db-v1.php',
            '_preview/search3-local-candidate/data/hotel-details-read-v1.php',
            '_preview/search3-local-candidate/data/hotel-details-v1.php',
            '_preview/search3-local-candidate/data/hotel-presentation-read-v1.php',
            '_preview/search3-local-candidate/data/price-calendar-core-v1.php',
            '_preview/search3-local-candidate/data/search3-destination-read-v1.php',
            '_preview/search3-local-candidate/data/search3-local-results-read-v1.php',
            '_preview/search3-next-candidate/data/db-v1.php',
            '_preview/search3-next-candidate/data/local-tv-catalog-read-v1.php',
            '_preview/search3-next-candidate/data/local-tv-catalog-v1.php',
            '_preview/search3-next-candidate/prototype-search/config.js',
            '_preview/search3-next-candidate/visual-search/index.php',
            'analytics-config.php',
            'analytics-v4.js',
            'api-v2.php',
            'data/anytour-search-meal-catalog-v1.php',
            'data/db-v1.php',
            'data/departures-v1.php',
            'data/hotel-search-v1.php',
            'data/search3-meal-catalog-read-v1.php',
            'home-entry-v1.php',
            'home-hero-v1-1100.avif',
            'home-hero-v1-680.avif',
            'home-hero-v1-680.jpg',
            'home-hero-v1.jpg',
            'home-v1.css',
            'home-v1.php',
            'index.php',
            'lead-form-guard-v1.js',
            'lead-search-context.js',
            'poisk-turov/index.php',
            'prototype-search/calendar-exact-hotel-v1.js',
            'prototype-search/hotel-popularity-v1.js',
            'prototype-search/lead.js',
            'prototype-search/messenger-context-v1.js',
            'prototype-search/messenger-flow-v1.js',
            'prototype-search/search-lifecycle-v1.js',
            'prototype-search/source-receipt-v1.js',
            'runtime-v3.js',
            'search-page-v2.php',
            'search3-canonical-profiles-v1.js',
            'seo-config.php',
            'site-footer-v1.php',
            'site-header-v2.css',
            'site-header-v2.php',
            'tour-controller-v4.js',
            'visual-search/assets/inter-form-v1.woff2',
            'visual-search/assets/inter-home-ru-v1.woff2',
            'visual-search/assets/inter-home-v1.woff2',
            'visual-search/filter-panel-v1.js',
            'visual-search/flight-picker-ui-v1.js',
            'visual-search/flight-picker-v18.js',
            'visual-search/index.html',
            'visual-search/lead-runtime-v1.js',
            'visual-search/live-bridge.js',
            'visual-search/mobile-controls-v1.css',
            'visual-search/offer-list-v1.js',
            'visual-search/public-analytics-v1.js',
            'visual-search/public-build.json',
            'visual-search/public-url-v1.js',
            'visual-search/result-styles-v1.js',
            'visual-search/result-view-v1.js',
            'visual-search/result-view-v2.js',
            'visual-search/result-view-v3.js',
            'visual-search/tour-view-v1.js',
            'visual-search/tour-view-v2.js',
            'visual-search/tour-view-v3.js',
        ))
         and all(AFTER[k]['state'] == 'present' and AFTER[k]['mode'] == '0644'
                 and (k in NEW or BEFORE[k]['mode'] == '0644')
                 and 0 < AFTER[k]['size'] <= root.MAX_BYTES and AFTER[k]['sha256'] != BEFORE[k].get('sha256')
                 for k in AFTER)
         and all((AFTER[k]['size'], AFTER[k]['sha256']) == EXPECTED[k] for k in AFTER)
         and all(type(pin['size']) is int and re.fullmatch('[0-9a-f]{64}', pin['sha256'])
                 for pin in AFTER.values())
         and GUARDS == tuple(sorted((set(predecessor.GUARDS) | set(BEFORE)) - set(AFTER))), 'distinct_assets')
    need(APPLY_COMMAND != '/update-search3-ui-5767' and UNDO_COMMAND != '/rollback-search3-ui-5767'
         and OFFER != 'public-search3-ui-5767-v1' and INVERSE != 'public-search3-ui-5767-v1-rollback'
         and all(APPLY_COMMAND != p.APPLY_COMMAND and UNDO_COMMAND != p.UNDO_COMMAND
                 and OFFER != p.OFFER and INVERSE != p.INVERSE for p in earlier), 'distinct_operation')


def check_predecessor():
    # Keep the native journal and receipt checks, including the immutable
    # run, owner, job, operation, ordered write set and restore proof.
    result = predecessor.original_install(PREDECESSOR_RUN)
    need(result.get('control_source') == PREDECESSOR_CONTROL and result.get('command_comment_id') == 8240453354
         and result.get('snapshot_sha256') == '79e2b115ee54ceb8387895f77a91c459e851edc4c7073182caf3295890d69ff3'
         and result.get('supplier_calls') == result.get('real_leads') == 0
         and 'kept' not in result and result.get('changed') == list(predecessor.AFTER)
         and 'media' not in result
         and result.get('restored') == [], 'predecessor_receipt')
    meta = api('/actions/artifacts/18294430433')
    need(meta.get('id') == 18294430433 and meta.get('digest') == 'sha256:b6ab55e9d389276e6756e1ce7a23749bcb2256915b2a56a1b04b23abbc0fc7b6'
         and meta.get('name') == f'search3-public-ui-5799-{PREDECESSOR_RUN}-1'
         and meta.get('expired') is False and meta.get('size_in_bytes') == 601
         and meta.get('workflow_run', {}).get('id') == PREDECESSOR_RUN
         and meta.get('workflow_run', {}).get('head_sha') == PREDECESSOR_CONTROL, 'predecessor_artifact')
    job = api('/actions/jobs/163699344461')
    need(job.get('id') == 163699344461 and job.get('run_id') == PREDECESSOR_RUN
         and job.get('run_attempt') == 1 and job.get('name') == predecessor.JOB
         and job.get('head_sha') == PREDECESSOR_CONTROL and job.get('status') == 'completed'
         and job.get('conclusion') == 'success', 'predecessor_job')


def check_stopped_attempt():
    # Pin the exact retained receipt reviewed offline. It proves refusal before
    # executing the remote script, not whether a host-key probe took place.
    command = f'/update-search3-ui-5767 {FAILED_CONTROL} public-search3-ui-5767-v1'
    comment = api(f'/issues/comments/{FAILED_COMMENT}')
    need(comment.get('id') == FAILED_COMMENT
         and comment.get('issue_url') == f'https://api.github.com/repos/{root.REPO}/issues/{AGE_RECOVERY_ISSUE}'
         and comment.get('created_at') == '2026-12-29T23:23:57Z', 'stopped_comment')
    previous.owner(comment, command)
    previous.check_journal({'command_comment_id': FAILED_COMMENT}, command)
    run = api(f'/actions/runs/{FAILED_RUN}')
    need(run.get('id') == FAILED_RUN and run.get('path') == root.WORKFLOW
         and run.get('head_sha') == FAILED_CONTROL and run.get('head_branch') == 'main'
         and run.get('event') == 'issue_comment' and run.get('run_attempt') == 1
         and run.get('status') == 'completed' and run.get('conclusion') == 'failure'
         and run.get('actor', {}).get('id') == run.get('triggering_actor', {}).get('id') == 226193297,
         'stopped_run')
    job = api(f'/actions/jobs/{FAILED_JOB}')
    need(job.get('id') == FAILED_JOB and job.get('run_id') == FAILED_RUN and job.get('run_attempt') == 1
         and job.get('head_sha') == FAILED_CONTROL and job.get('name') == 'search3-ui-5767-public-install'
         and job.get('status') == 'completed' and job.get('conclusion') == 'failure', 'stopped_job')
    meta = api(f'/actions/artifacts/{FAILED_RECEIPT}')
    need(meta.get('id') == FAILED_RECEIPT and meta.get('name') == f'search3-public-ui-5767-{FAILED_RUN}-1'
         and meta.get('digest') == 'sha256:' + FAILED_ZIP and meta.get('size_in_bytes') == 388
         and meta.get('expired') is False and meta.get('workflow_run', {}).get('id') == FAILED_RUN
         and meta.get('workflow_run', {}).get('head_sha') == FAILED_CONTROL, 'stopped_receipt')


def identity(event, env):
    control = env.get('GITHUB_SHA', '')
    comment = event.get('comment', {})
    command = comment.get('body', '')
    original = None
    if command != f'{APPLY_COMMAND} {control} {OFFER}':
        match = re.fullmatch(re.escape(UNDO_COMMAND + ' ' + control + ' ')
                             + r'([1-9][0-9]{0,19}) ' + re.escape(INVERSE), command)
        need(match is not None, 'command')
        original = int(match[1])
    previous.owner(comment, command)
    synthetic = {**event, 'comment': {**comment, 'body': f'{AGE_RECOVERY_PREFIX} {control} {AGE_RECOVERY_OPERATION}'}}
    _, comment_id = readiness_event(synthetic, env, age_recovery=True)
    run = int(env['GITHUB_RUN_ID'])
    history = {PREDECESSOR_RUN, FAILED_RUN, *(p.PREDECESSOR_RUN for p in ui_history())}
    need(run not in history and run != original
         and original not in history and comment_id != FAILED_COMMENT
         and control != FAILED_CONTROL, 'run_identity')
    return {'control_source': control, 'run_id': run, 'command_comment_id': comment_id}, original, command


def check_reviewed_control(control):
    # Delegate pre-5771 checks to the last installer without a pinned merge parent.
    earlier = ui_history()
    base = next(p for p in earlier if p.__name__ == 'search3_public_ui_5765')
    base.check_reviewed_control(control)
    parents = api('/git/commits/' + control)['parents']
    need(len(parents) == 2 and parents[0]['sha'] == CONTROL_PARENT, 'control_base')
    reviewed = parents[1]['sha']
    checks = root.pages('/commits/' + reviewed + '/check-runs', 'check_runs')
    required = ('search3-ui-5767-public-contracts',
                *(p.CONTRACT_JOB for p in earlier[:earlier.index(base)]), CONTRACT_JOB)
    for name in required:
        rows = [c for c in checks if c.get('name') == name and c.get('head_sha') == reviewed]
        need(rows and root.green(max(rows, key=lambda c: c['id'])), 'ui_control_checks')


def check_candidate():
    check_distinct_release()
    pr = api('/pulls/5807')
    need(pr.get('number') == 5807
         and pr.get('head', {}).get('sha') == SOURCE and pr.get('head', {}).get('repo', {}).get('full_name') == root.REPO
         and pr.get('base', {}).get('ref') == 'release/search3-production-ready-v1'
         and pr.get('merged') is True and pr.get('merge_commit_sha') == RELEASE, 'candidate_pr')
    source = api('/git/commits/' + SOURCE)
    need(source.get('tree', {}).get('sha') == TREE, 'candidate_tree')
    release = api('/git/commits/' + RELEASE)
    need(release['tree']['sha'] == TREE and [p['sha'] for p in release['parents']] == [BASE, SOURCE]
         and api('/git/ref/heads/release/search3-production-ready-v1')['object']['sha'] == RELEASE,
         'release_moved')
    for run_id, workflow in ((BUILD, 'build-search3-whole-site-preview'), (BROWSER, 'search3-visual-migration')):
        run = api('/actions/runs/' + str(run_id))
        need(run.get('id') == run_id and run.get('event') == 'pull_request'
             and run.get('path') == f'.github/workflows/{workflow}.yml'
             and run.get('head_sha') == SOURCE and run.get('run_attempt') == 1
             and run.get('status') == 'completed' and run.get('conclusion') == 'success', 'candidate_checks')
    artifacts = root.pages(f'/actions/runs/{BUILD}/artifacts', 'artifacts')
    matching = [a for a in artifacts if a.get('id') == ARTIFACT]
    need(len(matching) == 1 and matching[0].get('expired') is False
         and matching[0].get('digest') == 'sha256:' + ARCHIVE
         and matching[0].get('name') == f'search3-site-preview-{SOURCE}-{BUILD}-1', 'candidate_artifact')
    raw = root.download(ARTIFACT, ARCHIVE)
    need(len(raw) == matching[0]['size_in_bytes'], 'candidate_archive')
    return checked_payload(raw)


def original_install(run_id):
    run = api(f'/actions/runs/{run_id}')
    control = run.get('head_sha', '')
    need(re.fullmatch(r'[a-f0-9]{40}', control), 'original_control')
    artifact = previous.native_receipt(run_id, control, JOB, f'search3-public-ui-5807-{run_id}-1')
    evidence = previous.evidence_from(artifact)
    result = evidence.get('remote', {})
    need(evidence.get('status') == result.get('status') == 'installed_verified'
         and result.get('operation') == OFFER and result.get('source') == SOURCE and result.get('run_id') == run_id
         and result.get('control_source') == control and result.get('changed') == list(AFTER) and 'kept' not in result
         and result.get('restored') == [] and 'media' not in result
         and result.get('supplier_calls') == result.get('real_leads') == 0
         and result.get('snapshot_verified') is result.get('restore_drill_verified') is True, 'original_receipt')
    command = api('/issues/comments/' + str(result['command_comment_id']))
    previous.owner(command, f'{APPLY_COMMAND} {control} {OFFER}')
    need(command.get('issue_url') == f'https://api.github.com/repos/{root.REPO}/issues/{AGE_RECOVERY_ISSUE}',
         'original_journal')
    return result


def checked_payload(raw):
    """Read pinned regular files in memory. Never unpack or execute the preview site."""
    need(root.sha(raw) == ARCHIVE, 'archive_digest')
    with root.zip_files(raw) as archive:
        name = 'search3-whole-site-preview.tar.gz'
        need(archive.namelist().count(name) == 1, 'candidate_archive')
        content = archive.read(name)
    need(root.sha(content) == TAR_SHA256, 'tar_digest')
    # Some LIVE variants are built alongside the isolated review graph.
    # No review fallback or remapping of arbitrary archive paths is allowed.
    wanted = {('payload/visual-search/live-artifacts/' if k in LIVE else 'payload/') + k: k for k in AFTER}
    need(len(wanted) == len(AFTER), 'candidate_order')
    payload = {}
    with tarfile.open(fileobj=io.BytesIO(content), mode='r:gz') as package:
        for member in package:
            need(member.name not in ('payload/visual-search/result-styles-v1.js', 'payload/visual-search/result-view-v1.js', 'payload/visual-search/result-view-v2.js', 'payload/visual-search/result-view-v3.js', 'payload/visual-search/result-view-v4.js', 'payload/visual-search/tour-view-v1.js', 'payload/visual-search/tour-view-v2.js', 'payload/visual-search/tour-view-v3.js'), 'legacy_view_payload')
            if member.isfile() and member.name.startswith('payload/visual-search/live-artifacts/'):
                need(member.name in wanted, 'unreviewed_live_asset')
            path = wanted.get(member.name)
            if path is None:
                continue
            pin = AFTER[path]
            need(path not in payload and member.isfile() and member.mode == 0o644
                 and 0 < member.size == pin['size'] <= root.MAX_BYTES, 'candidate_member')
            data = package.extractfile(member).read()
            need(len(data) == pin['size'] and root.sha(data) == pin['sha256'], 'candidate_payload')
            payload[path] = base64.b64encode(data).decode('ascii')
    need(payload.keys() == AFTER.keys(), 'candidate_missing')
    return payload


def remote_program(ident, candidate, accepted):
    pins = {
        'IDENT': ident, 'SOURCE': SOURCE, 'BEFORE': BEFORE, 'AFTER': AFTER, 'GUARDED': GUARDS,
        'OFFER': OFFER, 'INVERSE': INVERSE, 'PAYLOAD': candidate, 'ACCEPTED': accepted, 'MAX_BYTES': root.MAX_BYTES,
    }
    prefix = ''.join(f'{key}={value!r}\n' for key, value in pins.items())
    file_operations = root.REMOTE.split('\ndef checked_protected_paths():', 1)[0]
    return prefix + file_operations + REMOTE + """
home = os.environ['HOME']
print(json.dumps(transaction(home+'/www/anytoour.ru',home+'/.anytoour-search3-root-gateway'),sort_keys=True))
"""


def run():
    temp = Path(os.environ['RUNNER_TEMP'])
    work = temp / 'search3-public-ui-5807'
    work.mkdir(mode=0o700)
    key, known = work / 'key', work / 'known'
    evidence = {'status': 'blocked_no_replay', 'ssh_requested': False}
    complete = False
    try:
        event = root._tv_json(Path(os.environ['GITHUB_EVENT_PATH']).read_bytes())
        ident, original, command = identity(event, os.environ)
        evidence.update(ident, predecessor_run=PREDECESSOR_RUN, source_artifact=ARTIFACT, next_release=RELEASE)
        control = ident['control_source']
        check_main(control)
        previous.check_journal(ident, command)
        check_distinct_release()
        check_stopped_attempt()
        if original:
            accepted = original_install(original)
            payload = remote_program(ident, {}, accepted)
        else:
            check_reviewed_control(control)
            candidate = check_candidate()
            check_predecessor()
            payload = remote_program(ident, candidate, None)

        host, user = os.environ['PREVIEW_HOST'], os.environ['PREVIEW_USER']
        need(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9.-]{0,252}', host)
             and re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}', user), 'ssh_identity')
        raw = os.environ['PREVIEW_KEY'].replace('\r', '')
        need(0 < len(raw) <= 32768, 'ssh_key')
        if not raw.startswith('-----BEGIN '):
            raw = base64.b64decode(raw, validate=True).decode()
        with key.open('x') as out:
            out.write(raw.rstrip() + '\n')
        key.chmod(0o600)
        scan = root.carrier.run(['ssh-keyscan', '-T', '15', '-t', 'ed25519', host])
        need(0 < len(scan) <= 8192, 'host_key')
        known.write_bytes(scan)
        known.chmod(0o600)
        options = ['-i', str(key), '-o', 'StrictHostKeyChecking=yes', '-o', 'UserKnownHostsFile=' + str(known),
                   '-o', 'GlobalKnownHostsFile=/dev/null', '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes',
                   '-o', 'ConnectTimeout=15']
        previous.check_journal(ident, command)
        check_main(control)
        evidence.update(status='unknown_no_replay', ssh_requested=True)
        root.home_finish_checkpoint(work, evidence)
        output = root.carrier.run(['ssh', *options, user+'@'+host, 'python3 -I -S -B -'],
                                  input=payload.encode(), timeout=180)
        need(len(output) < 16384, 'remote_receipt_size')
        result = root._tv_json(output)
        expected = 'restored_verified' if original else 'installed_verified'
        need(all(result.get(k) == v for k, v in ident.items()) and result.get('source') == SOURCE
             and result.get('operation') == (INVERSE if original else OFFER), 'remote_receipt_identity')
        evidence.update(status=result['status'], remote=result)
        complete = (result['status'] == expected and 'media' not in result
                    and 'kept' not in result and result.get('changed') == (list(reversed(AFTER)) if original else list(AFTER))
                    and result.get('restored') == [] and result.get('snapshot_verified') is True
                    and result.get('restore_drill_verified') is True
                    and result.get('supplier_calls') == result.get('real_leads') == 0)
    except (RuntimeError, KeyError, ValueError, OSError, subprocess.SubprocessError, tarfile.TarError, zipfile.BadZipFile) as error:
        evidence['error_type'] = type(error).__name__
        if isinstance(error, RuntimeError) and re.fullmatch(r'[a-z0-9_]{1,80}', str(error)):
            evidence['error_code'] = str(error)
    finally:
        key.unlink(missing_ok=True)
        known.unlink(missing_ok=True)
        root.home_finish_checkpoint(work, evidence)
    need(complete, 'operation_not_verified_no_replay')


if __name__ == '__main__':
    run()
