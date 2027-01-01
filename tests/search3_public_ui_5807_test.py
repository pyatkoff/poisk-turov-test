"""Offline admission, ordered publication and recovery for the Search3 UI."""

import base64
from copy import deepcopy
import io
import json
import os
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest
import zipfile
from unittest.mock import call, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/deploy'))
import search3_public_ui_5807 as release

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
PATHS = set(EXPECTED)
OLD_VIEWS = ('visual-search/result-styles-v1.js', 'visual-search/result-view-v1.js', 'visual-search/result-view-v2.js', 'visual-search/result-view-v3.js', 'visual-search/result-view-v4.js', 'visual-search/tour-view-v1.js', 'visual-search/tour-view-v2.js', 'visual-search/tour-view-v3.js')
OLD_VIEWS = set(OLD_VIEWS)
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
MEAL_GUARDS = ('data/anytour-search-meal-catalog-v1.php', 'data/search3-meal-catalog-read-v1.php')
RETAINED_VIEWS = set(MEAL_GUARDS) | (OLD_VIEWS - {'visual-search/result-view-v4.js'}) | ({'visual-search/result-view-v3.js', 'visual-search/tour-view-v3.js'} - PATHS)
CONTROL = 'b' * 40
ENV = {
    'GITHUB_REPOSITORY': release.root.REPO, 'GITHUB_REF': 'refs/heads/main',
    'GITHUB_WORKFLOW_REF': f'{release.root.REPO}/{release.root.WORKFLOW}@refs/heads/main',
    'GITHUB_ACTOR': 'pyatkoff', 'GITHUB_TRIGGERING_ACTOR': 'pyatkoff',
    'GITHUB_EVENT_NAME': 'issue_comment', 'GITHUB_RUN_ATTEMPT': '1',
    'GITHUB_RUN_ID': '1000', 'GITHUB_SHA': CONTROL,
}
TIME = '2026-12-28T00:00:00Z'
COMMAND = f'/update-search3-ui-5807 {CONTROL} public-search3-ui-5807-v1'
ROLLBACK = f'/rollback-search3-ui-5807 {CONTROL} 999 public-search3-ui-5807-v1-rollback'
EVENT = {
    'repository': {'full_name': release.root.REPO}, 'action': 'created',
    'issue': {'number': 1646},
    'comment': {'id': 100, 'body': COMMAND, 'created_at': TIME, 'updated_at': TIME,
                'user': {'id': 226193297}, 'author_association': 'OWNER'},
}
IDENT = {'control_source': CONTROL, 'run_id': 1000, 'command_comment_id': 100}


def pin(data):
    return {'state': 'present', 'mode': '0644', 'size': len(data), 'sha256': release.root.sha(data)}


def encoded(files):
    return {path: base64.b64encode(data).decode('ascii') for path, data in files.items()}


class Admission(unittest.TestCase):
    def test_exact_commands_source_and_write_set(self):
        self.assertEqual(release.identity(EVENT, ENV), (IDENT, None, COMMAND))
        event = deepcopy(EVENT)
        event['comment']['body'] = ROLLBACK
        self.assertEqual(release.identity(event, ENV), (IDENT, 999, ROLLBACK))
        self.assertEqual(release.SOURCE, 'bfc97456d1771c7bb1225978320d9c8e6808ae05')
        self.assertEqual(release.TREE, 'b84a84d6995d016b9e5e13e49370e2ab912c79dc')
        self.assertEqual(release.RELEASE, 'f22c99f1a7227c304bf98403b6c19fb8ecdbc3a7')
        self.assertEqual(release.BASE, '77ab1db29b9d610e01459719731de2c766ee4129')
        self.assertEqual(release.BUILD, 53076351155)
        self.assertEqual(release.BROWSER, 53076351145)
        self.assertEqual(release.ARTIFACT, 18376172108)
        self.assertEqual(release.ARCHIVE, '9d3c99569f47379f0a572d53f18bd85b25bc8f298171b7b6c2d6e6213f415ea8')
        self.assertEqual(release.TAR_SHA256, '1142080992754ec5130ac23e07e0cd79e60e7940a1e025217fc76101e55c9c3a')
        self.assertEqual(release.PREDECESSOR_RUN, 52877954862)
        self.assertEqual(release.PREDECESSOR_CONTROL, '30f17eb521092341bd4b0d38d224892deca3c9fb')
        self.assertEqual(release.CONTROL_PARENT, '36b20a27c75c3a6f324e9f0e9fbd58c694f1d379')
        prior = release.predecessor
        self.assertEqual(prior.__name__, 'search3_public_ui_5799')
        self.assertEqual(release.BASE, prior.RELEASE)
        release.check_distinct_release()
        self.assertEqual(release.NEW, NEW)
        self.assertEqual(release.LIVE, LIVE)
        self.assertEqual(len(release.BEFORE), 107)
        self.assertEqual(release.BEFORE, {**prior.BEFORE, **prior.AFTER, **{k: {'state': 'absent'} for k in NEW}})
        self.assertTrue(set(NEW).isdisjoint(prior.GUARDS))
        self.assertTrue(set(NEW).isdisjoint({*prior.BEFORE, *prior.AFTER}))
        self.assertEqual(tuple(k for k in release.AFTER if k.endswith('.webp')), NEW[:46])
        self.assertEqual(tuple(release.AFTER)[46:48], ('visual-search/hotel-suggestions-v1.json',
                                                       'visual-search/hotel-suggestions-v1.php'))
        self.assertTrue(set(MEAL_GUARDS).issubset(release.GUARDS))
        self.assertTrue(RETAINED_VIEWS.issubset(release.GUARDS))
        self.assertTrue(RETAINED_VIEWS.isdisjoint(release.AFTER))
        self.assertEqual(tuple(release.AFTER), tuple(EXPECTED))
        self.assertEqual(tuple(EXPECTED), NEW + ('visual-search/styles.css', 'visual-search/initial-form-v1.css', 'visual-search/home-mobile-v1.css', 'visual-search/home-form-v1.css', 'search3-local-db-provider-v1.js', 'visual-search/public-config-v1.js', 'visual-search/public-bootstrap-v1.js', 'prototype-search/data.js', 'visual-search/hotel-details-v1.js', 'visual-search/app.js', 'visual-search/public-contact-v1.js', 'visual-search/home-data-v1.js', 'visual-search/home-form-v1.js', 'visual-search/public-data-v1.js', 'visual-search/public-app-v1.js', 'visual-search/entry-app-v1.js', 'visual-search/entry-styles-v1.css', 'visual-search/entry-v1.php'))
        for name, (size, sha) in EXPECTED.items():
            self.assertEqual(release.AFTER[name], {'state': 'present', 'mode': '0644', 'size': size, 'sha256': sha})
            self.assertEqual(release.BEFORE[name]['state'], 'absent' if name in NEW else 'present')
            self.assertNotEqual(release.BEFORE[name].get('sha256'), sha)
        self.assertEqual(set(release.GUARDS), (set(prior.GUARDS) | set(release.BEFORE)) - PATHS)
        self.assertTrue(PATHS.isdisjoint(release.GUARDS))
        self.assertIs(release.REMOTE, prior.REMOTE)
        for name in ('poisk-turov/index.php', 'visual-search/public-build.json',
                     'analytics-v4.js', 'runtime-v3.js'):
            self.assertIn(name, release.GUARDS)

    def test_closed_scope_and_last_switch(self):
        self.assertEqual(tuple(release.AFTER)[-1], 'visual-search/entry-v1.php')
        self.assertEqual(release.EXPECTED, EXPECTED)
        self.assertTrue(PATHS.issubset(release.BEFORE))
        for name in release.AFTER:
            for field, value in (('size', 1), ('sha256', '0' * 64)):
                wrong = deepcopy(release.AFTER)
                wrong[name][field] = value
                with (self.subTest(name=name, field=field), patch.object(release, 'AFTER', wrong),
                      self.assertRaisesRegex(RuntimeError, 'distinct_assets')):
                    release.check_distinct_release()
        for bad in (dict(reversed(list(release.AFTER.items()))), dict(list(release.AFTER.items())[:-1]),
                    {**release.AFTER, 'poisk-turov/index.php': release.BEFORE['poisk-turov/index.php']},
                    {**release.AFTER, 'visual-search/entry-styles-v1.css': release.BEFORE['visual-search/entry-styles-v1.css']}):
            with patch.object(release, 'AFTER', bad), self.assertRaisesRegex(RuntimeError, 'distinct_assets'):
                release.check_distinct_release()
        for name in (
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
        ):
            self.assertIn(name, release.GUARDS)
        for name in ('_preview/search3-local-candidate/data/anytour-canonical-catalog-v1.php',
                     'data/hotel-search-v1.php', 'visual-search/public-analytics-v1.js'):
            self.assertIn(name, release.GUARDS)
        for key in ('SOURCE', 'TREE', 'ARTIFACT', 'BUILD', 'BROWSER', 'ARCHIVE', 'TAR_SHA256'):
            for previous in release.ui_history():
                with (self.subTest(key=key, previous=previous.__name__),
                      patch.object(release, key, getattr(previous, key)), self.assertRaises(RuntimeError)):
                    release.check_distinct_release()

    def test_review_requires_entire_control_chain(self):
        tree = {'parents': [{'sha': release.CONTROL_PARENT}, {'sha': CONTROL}]}
        required = tuple(f'search3-ui-{n}-public-contracts' for n in (5767, 5799, 5797, 5795, 5793, 5791, 5789, 5787, 5785, 5783, 5781, 5779, 5777, 5773, 5771, 5807))
        base = release.ui_history()[14]
        self.assertEqual(base.__name__, 'search3_public_ui_5765')
        with (patch.object(base, 'check_reviewed_control'), patch.object(release, 'api', return_value={
                'parents': [{'sha': '0' * 40}, {'sha': CONTROL}]}), self.assertRaisesRegex(RuntimeError, 'control_base')):
            release.check_reviewed_control(CONTROL)
        for omit in (*required, None):
            checks = [{'id': i, 'name': name, 'head_sha': CONTROL, 'status': 'completed', 'conclusion': 'success',
                       'app': {'slug': 'github-actions'}}
                      for i, name in enumerate(required) if name != omit]
            with (self.subTest(omit=omit), patch.object(release, 'api', return_value=tree),
                  patch.object(release.root, 'pages', return_value=checks),
                  patch.object(base, 'check_reviewed_control') as chain):
                if omit:
                    with self.assertRaises(RuntimeError):
                        release.check_reviewed_control(CONTROL)
                else:
                    release.check_reviewed_control(CONTROL)
                chain.assert_called_once_with(CONTROL)

    def test_reject_older_commands_wrong_owner_and_replay(self):
        old = [value for prior in release.ui_history() for value in (
            f'{prior.APPLY_COMMAND} {CONTROL} {prior.OFFER}',
            f'{prior.UNDO_COMMAND} {CONTROL} 999 {prior.INVERSE}',
            ROLLBACK.replace('999', str(prior.PREDECESSOR_RUN)))]
        for wrong in (COMMAND + ' visual-search/app.js', COMMAND + '\n',
                      COMMAND.replace(CONTROL, 'a' * 40), *old,
                      f'/update-search3-ui-5767 {CONTROL} public-search3-ui-5767-v1',
                      f'/rollback-search3-ui-5767 {CONTROL} 999 public-search3-ui-5767-v1-rollback',
                      ROLLBACK.replace('999', str(release.FAILED_RUN)),
                      ROLLBACK.replace('999', str(release.PREDECESSOR_RUN)),
                      ROLLBACK.replace('999', ENV['GITHUB_RUN_ID']), ROLLBACK + ' x'):
            event = deepcopy(EVENT)
            event['comment']['body'] = wrong
            with self.subTest(wrong=wrong), self.assertRaises(RuntimeError):
                release.identity(event, ENV)
        for section, key, wrong in [('issue', 'number', 4709), ('issue', 'pull_request', {'id': 5807}),
                                    ('comment', 'user', {'id': 1}), ('comment', 'author_association', 'MEMBER'),
                                    ('comment', 'updated_at', 'edited')]:
            event = deepcopy(EVENT)
            event[section][key] = wrong
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                release.identity(event, ENV)
        for key, wrong in [('GITHUB_RUN_ATTEMPT', '2'), ('GITHUB_REF', 'refs/heads/unreviewed'),
                           ('GITHUB_TRIGGERING_ACTOR', 'other')]:
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                release.identity(EVENT, {**ENV, key: wrong})

    def test_reject_unmerged_or_replaced_candidate(self):
        pr = {
            'number': 5807, 'state': 'closed', 'merged': True, 'merge_commit_sha': release.RELEASE,
            'head': {'sha': release.SOURCE, 'repo': {'full_name': release.root.REPO}},
            'base': {'ref': 'release/search3-production-ready-v1', 'repo': {'full_name': release.root.REPO}},
        }
        for wrong in ({'merged': False}, {'merge_commit_sha': CONTROL},
                      {'head': {**pr['head'], 'sha': CONTROL}}, {'base': {**pr['base'], 'ref': 'main'}}):
            with self.subTest(wrong=wrong), patch.object(release, 'api', return_value={**pr, **wrong}) as api:
                with self.assertRaisesRegex(RuntimeError, 'candidate_pr'):
                    release.check_candidate()
                api.assert_called_once_with('/pulls/5807')

    def test_receipt_requires_complete_ordered_install_and_owner(self):
        record = {**IDENT, 'source': release.SOURCE, 'operation': release.OFFER,
                  'status': 'installed_verified', 'changed': list(EXPECTED),
                  'restored': [], 'real_leads': 0, 'supplier_calls': 0,
                  'snapshot_verified': True, 'restore_drill_verified': True}
        command = {**EVENT['comment'], 'issue_url': f'https://api.github.com/repos/{release.root.REPO}/issues/1646'}
        for wrong in ({'changed': list(EXPECTED)[:-1]}, {'kept': []}, {'snapshot_verified': False},
                      {'restore_drill_verified': False}, {'source': release.predecessor.SOURCE},
                      {'operation': release.predecessor.OFFER}, {}):
            with (self.subTest(wrong=wrong), patch.object(release, 'api', side_effect=[
                    {'head_sha': CONTROL}, command]) as api,
                  patch.object(release.previous, 'native_receipt', return_value='fixture') as meta,
                  patch.object(release.previous, 'evidence_from', return_value={
                      'status': 'installed_verified', 'remote': {**record, **wrong}})):
                if wrong:
                    with self.assertRaisesRegex(RuntimeError, 'original_receipt'):
                        release.original_install(IDENT['run_id'])
                    api.assert_called_once_with('/actions/runs/1000')
                else:
                    self.assertEqual(release.original_install(IDENT['run_id']), record)
                    self.assertEqual(api.call_args_list, [call('/actions/runs/1000'), call('/issues/comments/100')])
                meta.assert_called_once_with(1000, CONTROL, release.JOB, 'search3-public-ui-5807-1000-1')

    def test_artifact_accepts_only_the_checked_files(self):
        files = {name: ('sample ' + name).encode() for name in release.AFTER}
        policy = {name: pin(data) for name, data in files.items()}

        def check(entries, wrong_pin=None, mode=0o644):
            content = io.BytesIO()
            with tarfile.open(fileobj=content, mode='w:gz') as archive:
                for name, data in entries:
                    prefix = 'payload/visual-search/live-artifacts/' if name in LIVE else 'payload/'
                    entry = tarfile.TarInfo(prefix + name)
                    entry.mode, entry.size = mode, len(data)
                    archive.addfile(entry, io.BytesIO(data))
            container = io.BytesIO()
            with zipfile.ZipFile(container, 'w') as archive:
                archive.writestr('search3-whole-site-preview.tar.gz', content.getvalue())
            raw = container.getvalue()
            pins = dict(AFTER=policy, TAR_SHA256=release.root.sha(content.getvalue()),
                        ARCHIVE=release.root.sha(raw))
            if wrong_pin:
                pins[wrong_pin] = '0' * 64
            with patch.multiple(release, **pins):
                return release.checked_payload(raw)

        entries = list(files.items())
        self.assertEqual(check(entries + [('analytics-v4.js', b'not selected'),
                                          ('visual-search/public-build.json', b'preview only')]), encoded(files))
        for name in files:
            with self.subTest(changed=name), self.assertRaisesRegex(RuntimeError, 'candidate_payload'):
                check({**files, name: b'X' + files[name][1:]}.items())
        for name in OLD_VIEWS:
            with self.subTest(legacy=name), self.assertRaisesRegex(RuntimeError, 'legacy_view_payload'):
                check(entries + [(name, b'not part of this package')])
        with self.assertRaisesRegex(RuntimeError, 'unreviewed_live_asset'):
            check(entries + [('visual-search/live-artifacts/unapproved.js', b'not approved')])
        missing = [e for e in entries if e[0] != LIVE[0]]
        with self.assertRaisesRegex(RuntimeError, 'candidate_missing'):
            check(missing)
        for wrong_mode in (0o600, 0o755):
            with self.subTest(mode=wrong_mode), self.assertRaisesRegex(RuntimeError, 'candidate_member'):
                check(entries, mode=wrong_mode)
        for wrong in (entries[:-1], entries + [entries[0]]):
            with self.subTest(count=len(wrong)), self.assertRaises(RuntimeError):
                check(wrong)
        for key in ('ARCHIVE', 'TAR_SHA256'):
            with self.subTest(key=key), self.assertRaises(RuntimeError):
                check(entries, key)

    def test_refused_command_and_payload_stay_consumed(self):
        for key in ('SOURCE', 'TREE', 'ARTIFACT', 'BUILD', 'BROWSER', 'ARCHIVE', 'TAR_SHA256'):
            with (self.subTest(key=key), patch.object(release, key, getattr(release, 'FAILED_TAR' if key == 'TAR_SHA256' else 'FAILED_' + key)),
                  self.assertRaises(RuntimeError)):
                release.check_distinct_release()
        with patch.object(release, 'RELEASE', release.UI_BASE), self.assertRaises(RuntimeError):
            release.check_distinct_release()
        config = deepcopy(release.AFTER)
        config['visual-search/entry-styles-v1.css'] = release.BEFORE['visual-search/entry-styles-v1.css']
        with patch.object(release, 'AFTER', config), self.assertRaisesRegex(RuntimeError, 'distinct_assets'):
            release.check_distinct_release()
        event = deepcopy(EVENT)
        event['comment']['id'] = release.FAILED_COMMENT
        with self.assertRaises(RuntimeError):
            release.identity(event, ENV)
        with self.assertRaises(RuntimeError):
            release.identity(EVENT, {**ENV, 'GITHUB_RUN_ID': str(release.FAILED_RUN)})

    def test_pinned_predecessor(self):
        record = {'control_source': release.PREDECESSOR_CONTROL, 'command_comment_id': 8240453354,
                  'snapshot_sha256': '79e2b115ee54ceb8387895f77a91c459e851edc4c7073182caf3295890d69ff3',
                  'supplier_calls': 0, 'real_leads': 0, 'restored': [], 'changed': list(release.predecessor.AFTER)}
        artifact = {'id': 18294430433, 'name': 'search3-public-ui-5799-52877954862-1',
                    'digest': 'sha256:b6ab55e9d389276e6756e1ce7a23749bcb2256915b2a56a1b04b23abbc0fc7b6', 'size_in_bytes': 601,
                    'expired': False, 'workflow_run': {'id': 52877954862, 'head_sha': release.PREDECESSOR_CONTROL}}
        job = {'id': 163699344461, 'run_id': 52877954862, 'run_attempt': 1,
               'name': release.predecessor.JOB, 'head_sha': release.PREDECESSOR_CONTROL,
               'status': 'completed', 'conclusion': 'success'}
        for wrong in ({'digest': 'sha256:' + '0'*64}, {'id': 1}, {'expired': True}, {'workflow_run': {}}, {}):
            with (self.subTest(wrong=wrong), patch.object(release, 'api', side_effect=[{**artifact, **wrong}, job]) as api,
                  patch.object(release.predecessor, 'original_install', return_value=record) as checked):
                calls = [call('/actions/artifacts/18294430433')]
                if wrong:
                    with self.assertRaisesRegex(RuntimeError, 'predecessor_artifact'):
                        release.check_predecessor()
                else:
                    release.check_predecessor()
                    calls.append(call('/actions/jobs/163699344461'))
                checked.assert_called_once_with(52877954862)
                self.assertEqual(api.call_args_list, calls)
        for key in job:
            with (self.subTest(key=key), patch.object(release, 'api', side_effect=[artifact, {**job, key: None}]),
                  patch.object(release.predecessor, 'original_install', return_value=record),
                  self.assertRaisesRegex(RuntimeError, 'predecessor_job')):
                release.check_predecessor()
        for wrong in ({'control_source': CONTROL}, {'snapshot_sha256': '0'*64}, {'real_leads': 1},
                      {'supplier_calls': 1}, {'command_comment_id': 1}, {'restored': ['other']}, {'media': {}},
                      {'kept': list(MEAL_GUARDS)}, {'kept': []}, {'changed': []}):
            with (self.subTest(wrong=wrong), patch.object(release, 'api') as api,
                  patch.object(release.predecessor, 'original_install', return_value={**record, **wrong}),
                  self.assertRaisesRegex(RuntimeError, 'predecessor_receipt')):
                release.check_predecessor()
            api.assert_not_called()

    def test_exact_frozen_failure_proof(self):
        self.assertEqual(release.FAILED_RECEIPT, 18194055930)
        self.assertEqual(release.FAILED_JOB, 162886674923)
        self.assertEqual(release.FAILED_RUN, 52636268499)
        self.assertEqual(release.FAILED_COMMENT, 8203256314)
        self.assertEqual(release.FAILED_CONTROL, 'a810850a0cfebe4e2fdbe37e46c2c88c62eb8567')
        self.assertEqual(release.FAILED_ZIP, '10f9c6dd9258f45cd09bf47457d09f02bfb08c13d7d0424685c58c08e62ca2ed')
        text = f'/update-search3-ui-5767 {release.FAILED_CONTROL} public-search3-ui-5767-v1'
        old = '2026-12-29T23:23:57Z'
        owner = {'id': 226193297}
        comment = {'id': release.FAILED_COMMENT, 'body': text, 'author_association': 'OWNER', 'user': owner,
                   'issue_url': f'https://api.github.com/repos/{release.root.REPO}/issues/1646',
                   'created_at': old, 'updated_at': old}
        common = {'status': 'completed', 'conclusion': 'failure', 'run_attempt': 1, 'head_sha': release.FAILED_CONTROL}
        run = {**common, 'id': release.FAILED_RUN, 'head_branch': 'main', 'event': 'issue_comment',
               'path': release.root.WORKFLOW, 'actor': owner, 'triggering_actor': owner}
        job = {**common, 'id': release.FAILED_JOB, 'run_id': release.FAILED_RUN,
               'name': 'search3-ui-5767-public-install'}
        meta = {'id': release.FAILED_RECEIPT, 'workflow_run': run, 'size_in_bytes': 388, 'expired': False,
                'name': 'search3-public-ui-5767-52636268499-1', 'digest': 'sha256:' + release.FAILED_ZIP}
        for index, wrong in ((0, {'updated_at': 'edited'}), (1, {'run_attempt': 2}), (1, {'conclusion': 'success'}),
                             (2, {'run_id': 1}), (3, {'expired': True}), (3, {'digest': 'sha256:' + 'a'*64}),
                             (3, {'size_in_bytes': 389}), (3, {})):
            rows = [comment, run, job, meta]
            rows[index] = {**rows[index], **wrong}
            with (self.subTest(index=index, wrong=wrong), patch.object(release, 'api', side_effect=rows),
                  patch.object(release.previous, 'check_journal', autospec=True) as journal):
                if wrong:
                    with self.assertRaises(RuntimeError):
                        release.check_stopped_attempt()
                else:
                    release.check_stopped_attempt()
                    journal.assert_called_once_with({'command_comment_id': release.FAILED_COMMENT}, text)

    def test_refusal_proof_failure_stops_before_transport(self):
        with tempfile.TemporaryDirectory() as work:
            event = Path(work) / 'event.json'
            event.write_text(json.dumps(EVENT), encoding='utf-8')
            env = {**ENV, 'RUNNER_TEMP': work, 'GITHUB_EVENT_PATH': str(event)}
            with (patch.dict(os.environ, env), patch.object(release, 'check_main', autospec=True),
                  patch.object(release.previous, 'check_journal', autospec=True),
                  patch.object(release, 'check_stopped_attempt', side_effect=RuntimeError('stopped_receipt')) as stopped,
                  patch.object(release.root.carrier, 'run') as transport,
                  patch.object(release, 'check_candidate') as candidate, self.assertRaises(RuntimeError)):
                release.run()
            stopped.assert_called_once_with()
            transport.assert_not_called()
            candidate.assert_not_called()

    def test_no_media_reinstallation(self):
        self.assertFalse(hasattr(release, 'media_archive'))
        self.assertFalse(hasattr(release, 'MEDIA_REMOTE'))
        self.assertNotIn('install_media', release.remote_program(IDENT, {}, None))
        self.assertNotIn('install_media', release.remote_program(IDENT, {}, {}))

    def test_runner_requires_full_receipt(self):
        examples = [list(release.AFTER), list(release.AFTER)[:-1]]
        if len(release.AFTER) > 1:
            examples.append(list(reversed(release.AFTER)))
        for changed in examples:
            with self.subTest(changed=len(changed)), tempfile.TemporaryDirectory() as work:
                event = Path(work) / 'event.json'
                event.write_text(json.dumps(EVENT), encoding='utf-8')
                env = {**ENV, 'RUNNER_TEMP': work, 'GITHUB_EVENT_PATH': str(event),
                       'PREVIEW_HOST': 'fixture.invalid', 'PREVIEW_USER': 'fixture',
                       'PREVIEW_KEY': '-----BEGIN FIXTURE-----'}
                result = {**IDENT, 'source': release.SOURCE, 'operation': release.OFFER,
                          'status': 'installed_verified', 'changed': changed, 'restored': [],
                          'snapshot_verified': True, 'restore_drill_verified': True,
                          'supplier_calls': 0, 'real_leads': 0}
                responses = [b'fixture-host-key', json.dumps(result).encode()]
                with (patch.dict(os.environ, env),
                      patch.object(release, 'check_main', autospec=True) as main,
                      patch.object(release.previous, 'check_journal', autospec=True) as journal,
                      patch.object(release, 'check_stopped_attempt', autospec=True) as stopped,
                      patch.object(release, 'check_reviewed_control', autospec=True) as control,
                      patch.object(release, 'check_candidate', return_value=encoded(
                          {name: b'fixture' for name in release.AFTER})) as candidate,
                      patch.object(release, 'check_predecessor', autospec=True) as predecessor,
                      patch.object(release.root.carrier, 'run', side_effect=responses) as transport):
                    if changed == list(EXPECTED):
                        release.run()
                    else:
                        with self.assertRaises(RuntimeError):
                            release.run()
                self.assertEqual(main.call_args_list, [call(CONTROL), call(CONTROL)])
                self.assertEqual(journal.call_args_list, [call(IDENT, COMMAND), call(IDENT, COMMAND)])
                stopped.assert_called_once_with()
                control.assert_called_once_with(CONTROL)
                candidate.assert_called_once_with()
                predecessor.assert_called_once_with()
                self.assertEqual([x.args[0][0] for x in transport.call_args_list], ['ssh-keyscan', 'ssh'])
                folder = Path(work) / 'search3-public-ui-5807'
                self.assertFalse((folder / 'key').exists())
                self.assertFalse((folder / 'known').exists())
                receipt = json.loads((folder / 'evidence.json').read_text(encoding='utf-8'))
                self.assertEqual(receipt['remote'], result)


@unittest.skipUnless(sys.platform == 'linux', 'Production file primitives require Linux')
class Transaction(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        home = Path(work.name)
        self.public = home / 'public'
        self.backup = home / 'private'
        self.backup.mkdir(mode=0o700)
        self.guard = 'analytics-v4.js'
        self.php = 'poisk-turov/index.php'
        self.old = {name: ('old ' + name).encode() for name in release.AFTER if name not in NEW}
        self.old.update({name: ('retained ' + name).encode() for name in RETAINED_VIEWS})
        self.old[self.guard] = b'unchanged analytics'
        self.old[self.php] = b'unchanged PHP'
        self.new = {name: ('updated ' + name).encode() for name in release.AFTER}
        for name, data in self.old.items():
            file = self.public / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(data)
            file.chmod(0o644)
        self.inodes = {name: (self.public / name).stat().st_ino for name in self.old}
        baseline = {name: pin(data) for name, data in self.old.items()}
        baseline.update({k: {'state': 'absent'} for k in NEW})
        policy = patch.multiple(release, BEFORE=baseline, AFTER={name: pin(data) for name, data in self.new.items()},
                                GUARDS=tuple(sorted(RETAINED_VIEWS | {self.guard, self.php})))
        policy.start()
        self.addCleanup(policy.stop)

    def execute(self, accepted=None, fail_at=None, observe=None):
        ident = IDENT if accepted is None else {**IDENT, 'run_id': 1001, 'command_comment_id': 101}
        payload = {} if accepted else encoded(self.new)
        scope = {}
        program, sep, _ = release.remote_program(ident, payload, accepted).rpartition('\nhome = ')
        self.assertTrue(sep)
        exec(compile(program, '<public-ui-transaction>', 'exec'), scope)
        if observe is not None:
            exchange = scope['checked_pair']

            def record(*args):
                exchange(*args)
                if args[2].startswith('drill/'):
                    return
                observe.append((args[2], tuple((self.public / path).read_bytes()
                                              if (self.public / path).exists() else None for path in EXPECTED)))

            scope['checked_pair'] = record
        if fail_at:
            checked_pair = scope['checked_pair']

            def fail_once(*args):
                checked_pair(*args)
                if args[2] == fail_at:
                    scope['checked_pair'] = checked_pair
                    raise OSError('simulated failure after intermediate exchange')

            scope['checked_pair'] = fail_once
        return scope['transaction'](str(self.public), str(self.backup))

    def assert_original(self):
        for name in NEW:
            self.assertFalse(os.path.lexists(self.public / name))
        for name, data in self.old.items():
            file = self.public / name
            self.assertEqual(file.read_bytes(), data)
            self.assertEqual(file.stat().st_ino, self.inodes[name])
            self.assertEqual(file.stat().st_mode & 0o777, 0o644)

    def test_install_snapshot_drill_and_exact_rollback(self):
        result = self.execute()
        self.assertEqual(result['status'], 'installed_verified')
        self.assertTrue(result['snapshot_verified'] and result['restore_drill_verified'])
        self.assertEqual(result['changed'], list(self.new))
        private = self.backup / release.OFFER
        self.assertEqual(release.root.sha((private / 'snapshot/manifest.json').read_bytes()), result['snapshot_sha256'])
        for index, (name, data) in enumerate(self.new.items()):
            self.assertEqual((self.public / name).read_bytes(), data)
            for copy in ('snapshot', 'drill'):
                if name in NEW:
                    self.assertFalse(os.path.lexists(private / copy / str(index)))
                else:
                    self.assertEqual((private / copy / str(index)).read_bytes(), self.old[name])
        for name in RETAINED_VIEWS | {self.guard, self.php}:
            self.assertEqual((self.public / name).read_bytes(), self.old[name])
            self.assertEqual((self.public / name).stat().st_ino, self.inodes[name])
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')
        undone = self.execute(result)
        self.assertEqual(undone['status'], 'restored_verified')
        self.assertEqual(undone['changed'], list(reversed(self.new)))
        self.assertNotIn('kept', result)
        self.assertNotIn('kept', undone)
        self.assert_original()

    def test_predecessor_and_guard_drift_refuse_before_write(self):
        for name in self.old:
            with self.subTest(name=name):
                current = self.public / name
                current.write_bytes(b'new owner update')
                self.assertEqual(self.execute()['status'], 'blocked_no_replay')
                self.assertFalse(list(self.backup.iterdir()))
                self.assertEqual(current.read_bytes(), b'new owner update')
                current.write_bytes(self.old[name])
                self.assert_original()

    def test_missing_installed_asset_never_created(self):
        for name in self.old:
            with self.subTest(name=name):
                current = self.public / name
                parked = self.public / 'parked'
                current.rename(parked)
                self.assertEqual(self.execute()['status'], 'blocked_no_replay')
                self.assertFalse(os.path.lexists(current))
                self.assertFalse(list(self.backup.iterdir()))
                parked.rename(current)
                self.assert_original()

    def test_meal_catalog_drift_blocks_inverse_before_reservation(self):
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        for name in MEAL_GUARDS:
            with self.subTest(name=name):
                current = self.public / name
                current.write_bytes(b'owner update')
                result = self.execute(installed)
                self.assertEqual(result['status'], 'blocked_no_replay')
                self.assertEqual(result['changed'], [])
                self.assertFalse((self.backup / release.INVERSE).exists())
                self.assertEqual(current.read_bytes(), b'owner update')
                self.assertEqual(current.stat().st_ino, self.inodes[name])
                self.assertTrue(all((self.public / k).read_bytes() == v for k, v in self.new.items()))
                current.write_bytes(self.old[name])
        self.assertEqual(self.execute(installed)['status'], 'restored_verified')
        self.assert_original()

    def test_rollback_rejects_replaced_inode(self):
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        name = list(self.new)[0]
        foreign = self.public / name
        clone = self.public / 'replacement'
        clone.write_bytes(self.new[name])
        clone.chmod(0o644)
        inode = clone.stat().st_ino
        clone.replace(foreign)
        self.assertEqual(self.execute(installed)['status'], 'blocked_no_replay')
        self.assertEqual(foreign.stat().st_ino, inode)
        for key, data in self.new.items():
            self.assertEqual((self.public / key).read_bytes(), data)

    def test_inverse_interrupted_after_reverse_exchange_restores_installed_graph(self):
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        before = {name: (self.public / name).stat().st_ino for name in self.new}
        changed = list(reversed(self.new))
        self.assertEqual(changed[0], 'visual-search/entry-v1.php')
        result = self.execute(installed, fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        for name, data in self.new.items():
            current = self.public / name
            self.assertEqual(current.read_bytes(), data)
            self.assertEqual(current.stat().st_ino, before[name])
        for name in RETAINED_VIEWS:
            self.assertEqual((self.public / name).read_bytes(), self.old[name])
            self.assertEqual((self.public / name).stat().st_ino, self.inodes[name])

    def test_exchange_order_in_both_directions(self):
        order = list(EXPECTED)
        events = []
        installed = self.execute(observe=events)
        self.assertEqual(installed['status'], 'installed_verified')
        old, new = self.old, self.new
        self.assertEqual(events, [
            (path, tuple(new[key] if j <= i else old.get(key) for j, key in enumerate(order)))
            for i, path in enumerate(order)])
        events.clear()
        restored = self.execute(installed, observe=events)
        self.assertEqual(restored['status'], 'restored_verified')
        self.assertEqual(events, [
            (order[i], tuple(new[key] if j < i else old.get(key) for j, key in enumerate(order)))
            for i in reversed(range(len(order)))])
        self.assert_original()

    def _interruption(self, index):
        changed = list(self.new)[:index+1]
        result = self.execute(fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        self.assert_original()

    def _inverse_interruption(self, index):
        installed = self.execute()
        self.assertEqual(installed['status'], 'installed_verified')
        changed = list(reversed(self.new))[:index+1]
        before = {name: (self.public / name).stat().st_ino for name in self.new}
        result = self.execute(installed, fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        for name, data in self.new.items():
            current = self.public / name
            self.assertEqual(current.read_bytes(), data)
            self.assertEqual(current.stat().st_ino, before[name])

    def test_new_path_cannot_replace_an_existing_file(self):
        for name in NEW:
            path = self.public / name
            with self.subTest(path=name):
                path.write_bytes(b'owner file')
                inode = path.stat().st_ino
                self.assertEqual(self.execute()['status'], 'blocked_no_replay')
                self.assertEqual(path.stat().st_ino, inode)
                self.assertEqual(path.read_bytes(), b'owner file')
                self.assertFalse(list(self.backup.iterdir()))
                path.unlink()
                self.assert_original()

    def test_partial_install_preserves_the_original_set(self):
        changed = list(self.new)[:max(1, len(self.new) // 2)]
        result = self.execute(fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        self.assert_original()
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')

    def test_failed_install_restores_the_original_set(self):
        changed = list(self.new)
        result = self.execute(fail_at=changed[-1])
        self.assertEqual(result['status'], 'automatically_restored_no_replay')
        self.assertEqual(result['changed'], changed)
        self.assertEqual(result['restored'], changed[::-1])
        self.assert_original()
        self.assertEqual(self.execute()['status'], 'blocked_no_replay')

    def test_rollback_rejects_an_intervening_edit(self):
        installed = self.execute()
        path = list(self.new)[len(self.new) // 2]
        (self.public / path).write_bytes(b'new owner update')
        self.assertEqual(self.execute(installed)['status'], 'blocked_no_replay')
        for name, data in self.new.items():
            self.assertEqual((self.public / name).read_bytes(), b'new owner update' if name == path else data)

    def test_failed_inverse_restores_installed_set(self):
        installed = self.execute()
        order = list(reversed(self.new))
        changed = order[:max(1, len(order) // 2)]
        before = {name: (self.public / name).stat().st_ino for name in self.new}
        outcome = self.execute(installed, fail_at=changed[-1])
        self.assertEqual(outcome['status'], 'automatically_restored_no_replay')
        self.assertEqual(outcome['changed'], changed)
        self.assertEqual(outcome['restored'], changed[::-1])
        for name, data in self.new.items():
            current = self.public / name
            self.assertEqual(current.read_bytes(), data)
            self.assertEqual(current.stat().st_ino, before[name])
            self.assertEqual(current.stat().st_mode & 0o777, 0o644)
        self.assertEqual(self.execute(installed)['status'], 'blocked_no_replay')


# Each interruption needs its own fresh operation directory and inode set.
for index in range(len(EXPECTED)):
    setattr(Transaction, f'test_install_after_exchange_{index + 1}', lambda self, i=index: self._interruption(i))
    setattr(Transaction, f'test_restore_after_exchange_{index + 1}', lambda self, i=index: self._inverse_interruption(i))


if __name__ == '__main__':
    unittest.main()
