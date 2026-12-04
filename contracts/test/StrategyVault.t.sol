// SPDX-License-Identifier: MIT
pragma solidity 0.8.27;

import "../src/StrategyVault.sol";

interface Vm {
    function readFile(string calldata) external view returns (string memory);
    function parseJsonString(string calldata, string calldata) external pure returns (string memory);
    function parseBytes(string calldata) external pure returns (bytes memory);
    function deal(address, uint256) external;
    function prank(address) external;
    function expectRevert(bytes4) external;
}

interface IWeth is IToken {
    function deposit() external payable;
}

interface IPoolRouter is IRouter {
    function addLiquidity(address, address, uint256, uint256, uint256, uint256, address, uint256)
        external
        returns (uint256, uint256, uint256);
}

contract StrategyVaultTest {
    Vm constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    IWeth a;
    IWeth b;
    IPoolRouter router;
    StrategyVault vault;
    address constant trader = address(0x1234);
    address constant treasury = address(0x5678);

    function deployPackage(string memory path, bool prefixed, bytes memory args) internal returns (address deployed) {
        string memory hexCode = vm.parseJsonString(vm.readFile(string.concat("../node_modules/", path)), ".bytecode");
        bytes memory code = bytes.concat(vm.parseBytes(prefixed ? hexCode : string.concat("0x", hexCode)), args);
        assembly { deployed := create(0, add(code, 32), mload(code)) }
        require(deployed != address(0));
    }

    function setUp() public {
        vm.deal(address(this), 100 ether);
        a = IWeth(deployPackage("canonical-weth/build/contracts/WETH9.json", true, ""));
        b = IWeth(deployPackage("canonical-weth/build/contracts/WETH9.json", true, ""));
        address factory =
            deployPackage("@uniswap/v2-core/build/UniswapV2Factory.json", false, abi.encode(address(this)));
        router = IPoolRouter(
            deployPackage("@uniswap/v2-periphery/build/UniswapV2Router02.json", false, abi.encode(factory, address(a)))
        );
        a.deposit{value: 30 ether}();
        b.deposit{value: 30 ether}();
        a.approve(address(router), 20 ether);
        b.approve(address(router), 20 ether);
        router.addLiquidity(address(a), address(b), 20 ether, 20 ether, 0, 0, address(this), block.timestamp);
        vault = new StrategyVault(address(this), trader, treasury, address(0x7777), a, b, router, 1 ether, 2 ether);
        a.transfer(address(vault), 5 ether);
    }

    function trade(bool forward, uint256 amount, uint256 nonce) internal returns (uint256) {
        address[] memory path = new address[](2);
        path[0] = address(forward ? a : b);
        path[1] = address(forward ? b : a);
        uint256 floor = router.getAmountsOut(amount, path)[1];
        vm.prank(trader);
        return vault.executeSwap(forward, amount, floor, block.timestamp + 30, nonce);
    }

    function testFuzzRoundTrip(uint96 seed) public {
        uint256 size = uint256(seed) % (1 ether - 100) + 100;
        uint256 received = trade(true, size, 0);
        require(b.balanceOf(address(vault)) == received);
        trade(false, received, 1);
        require(vault.nonce() == 2 && b.balanceOf(address(vault)) == 0);
    }

    function testDuplicateNonceRejected() public {
        trade(true, 1 ether, 0);
        vm.prank(trader);
        vm.expectRevert(StrategyVault.InvalidOrder.selector);
        vault.executeSwap(true, 1 ether, 1, block.timestamp, 0);
    }

    function testRetirementSurvivesResumeAndRejectsOldSigner() public {
        vault.retire();
        vm.prank(trader);
        vm.expectRevert(StrategyVault.Inactive.selector);
        vault.executeSwap(true, 1 ether, 1, block.timestamp, 0);
        vm.expectRevert(StrategyVault.Inactive.selector);
        vault.setPaused(false);
    }

    function testPauseRecoveryBothAssets() public {
        trade(true, 1 ether, 0);
        vm.expectRevert(StrategyVault.InvalidOrder.selector);
        vault.recover();
        vault.setPaused(true);
        vault.recover();
        require(a.balanceOf(treasury) == 4 ether && b.balanceOf(treasury) > 0);
        require(a.balanceOf(address(vault)) == 0 && b.balanceOf(address(vault)) == 0);
    }

    function testGuardianCannotWithdrawOrResume() public {
        vault.setPaused(true);
        vm.prank(address(0x7777));
        vm.expectRevert(StrategyVault.Unauthorized.selector);
        vault.recover();
        vm.prank(address(0x7777));
        vm.expectRevert(StrategyVault.Unauthorized.selector);
        vault.setPaused(false);
        vm.prank(address(0x7777));
        vault.retire();
        require(vault.retired());
    }

    function testExpiryAndPausedSwapPreserveNonce() public {
        vm.prank(trader);
        vm.expectRevert(StrategyVault.InvalidOrder.selector);
        vault.executeSwap(true, 100, 1, block.timestamp + 121, 0);
        vault.setPaused(true);
        vm.prank(trader);
        vm.expectRevert(StrategyVault.Inactive.selector);
        vault.executeSwap(true, 100, 1, block.timestamp, 0);
        require(vault.nonce() == 0);
        vault.setPaused(false);
        trade(true, 1 ether, 0);
        require(vault.nonce() == 1);
    }

    function testRolesAndLimits() public {
        vm.prank(trader);
        vm.expectRevert(StrategyVault.Unauthorized.selector);
        vault.retire();
        vm.expectRevert(StrategyVault.Unauthorized.selector);
        vault.executeSwap(true, 1, 1, block.timestamp, 0);
        vm.prank(trader);
        vm.expectRevert(StrategyVault.InvalidOrder.selector);
        vault.executeSwap(true, 2 ether, 1, block.timestamp, 0);
        vm.prank(trader);
        vm.expectRevert(StrategyVault.InvalidOrder.selector);
        vault.executeSwap(true, 1 ether, 1, block.timestamp, 0);
    }
}
